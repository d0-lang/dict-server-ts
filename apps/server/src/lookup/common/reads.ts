/**
 * What each lookup reads from its dictionary file. Only the corpus dump
 * logs it (`apps/server/eval/lookup-dump.ts`): after a new build, it runs
 * every logged read again and replays just the lookups whose reads now
 * return other rows. With the same code, a lookup depends on nothing else
 * in the file, so the others answer as before.
 *
 * A cache that keeps rows across lookups must let its reads count for every
 * lookup it serves, or a lookup that hits it would seem to read nothing: a
 * value kept per key is built with `keptReads` and `readAgain` on each hit, and
 * a value built once per file with `fileReads`. `reads.test.ts` checks that
 * every lookup reads the same with its caches warm as with all of them
 * cold. Without a log (the server, the tests), these only run what they are
 * given.
 */
import type { Database } from "bun:sqlite";

/** Ids of reads in a `ReadLog`. */
export type Reads = ReadonlyArray<number>;

type Tracker = {
  readonly add: (reads: Iterable<number>) => void;
  readonly gather: <V>(compute: () => V) => {
    readonly value: V;
    readonly reads: Reads;
  };
  readonly file: <V>(compute: () => V) => V;
};

let tracker: Tracker | undefined;

/** `compute`, and while reads are logged, the reads it made, to keep with its value. */
export const keptReads = <V>(
  compute: () => V,
): { readonly value: V; readonly reads?: Reads } =>
  tracker === undefined ? { value: compute() } : tracker.gather(compute);

/** Counts a kept value's reads for the lookup it serves again. */
export const readAgain = (reads: Reads | undefined): void => {
  if (tracker !== undefined && reads !== undefined) tracker.add(reads);
};

/** `compute`, for a value built once per file: its reads are the file's, not a lookup's. */
export const fileReads = <V>(compute: () => V): V =>
  tracker === undefined ? compute() : tracker.file(compute);

/** One distinct read: a statement, how it was run, its parameters, and a digest of what it returned. */
export type Read = {
  readonly sql: string;
  readonly method: string;
  readonly params: string;
  readonly digest: string;
};

/** A digest of a statement's result, to tell whether two builds return the same. */
export const digestOf = (result: unknown): string =>
  Bun.hash(JSON.stringify(result) ?? "undefined").toString(36);

const METHODS = ["all", "get", "values", "iterate", "run"] as const;

export type ReadLog = {
  /** Every distinct read so far, by id. */
  readonly reads: ReadonlyArray<Read>;
  /** Reads made outside a lookup, or for values built once per file. */
  readonly file: ReadonlySet<number>;
  /** Runs `lookup`, and gives what it read. */
  readonly lookup: <V>(lookup: () => V) => {
    readonly value: V;
    readonly reads: Reads;
  };
  /** Statements run so far, read or not. */
  readonly statements: () => number;
};

/**
 * Logs every read `client` makes from now on. `known` are reads logged
 * before, which keep their ids and digests.
 */
export const logReads = (
  client: Database,
  known: ReadonlyArray<Read> = [],
): ReadLog => {
  const reads: Array<Read> = [...known];
  const ids = new Map(
    reads.map((read, id) => [keyOf(read.sql, read.method, read.params), id]),
  );
  const file = new Set<number>();
  // The read sets being gathered: a lookup's and those of the values it
  // builds for caches, or the file's.
  let open: Array<Set<number>> = [file];
  let statements = 0;
  const add = (reads: Iterable<number>) => {
    for (const id of reads) for (const set of open) set.add(id);
  };
  tracker = {
    add,
    gather: (compute) => {
      const set = new Set<number>();
      open.push(set);
      try {
        return { value: compute(), reads: [...set] };
      } finally {
        open.pop();
      }
    },
    file: (compute) => {
      const outer = open;
      open = [file];
      try {
        return compute();
      } finally {
        open = outer;
      }
    },
  };
  const logged = new WeakSet<object>();
  const log = <S extends object>(statement: S, sql: string): S => {
    if (logged.has(statement)) return statement;
    logged.add(statement);
    const methods = statement as unknown as Record<string, unknown>;
    for (const method of METHODS) {
      const run = methods[method];
      if (typeof run !== "function") continue;
      methods[method] = (...args: Array<unknown>) => {
        statements++;
        let result = run.apply(statement, args);
        // An iterator is read through, so its rows can be digested.
        if (method === "iterate") result = [...(result as Iterable<unknown>)];
        const params = JSON.stringify(args);
        const key = keyOf(sql, method, params);
        let id = ids.get(key);
        if (id === undefined) {
          id = reads.length;
          reads.push({ sql, method, params, digest: digestOf(result) });
          ids.set(key, id);
        }
        for (const set of open) set.add(id);
        return method === "iterate"
          ? (result as Array<unknown>)[Symbol.iterator]()
          : result;
      };
    }
    return statement;
  };
  const { query, prepare } = client;
  client.query = ((sql: string) =>
    log(query.call(client, sql), sql)) as unknown as typeof client.query;
  client.prepare = ((...args: Parameters<typeof prepare>) =>
    log(
      prepare.apply(client, args),
      String(args[0]),
    )) as unknown as typeof client.prepare;
  return {
    reads,
    file,
    lookup: (lookup) => {
      const outer = open;
      const set = new Set<number>();
      open = [set];
      try {
        return { value: lookup(), reads: [...set] };
      } finally {
        open = outer;
      }
    },
    statements: () => statements,
  };
};

const keyOf = (sql: string, method: string, params: string) =>
  `${method}\u0000${params}\u0000${sql}`;
