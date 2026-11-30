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
 *
 * Entry ids are numbered in extract order, so one entry more or less early
 * in a new build shifts the ids of all after it. A lookup uses an id only to
 * fetch its entry, to tell two entries apart and to order them, never for
 * its number, and the order stays. So the log names each entry instead
 * (`Hund NOUN noun #1`), in what reads return and in what they are given,
 * and a read is the same in two builds when it is about the same entries.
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

/**
 * One distinct read: a statement, how it was run, its parameters, and a
 * digest of what it returned, both with entries by name.
 */
export type Read = {
  readonly sql: string;
  readonly method: string;
  readonly params: string;
  readonly digest: string;
};

/** Every entry of a file by name, and back. */
export type EntryNames = {
  readonly nameOf: (id: number) => string;
  readonly idOf: (name: string) => number | undefined;
};

/**
 * A name for each entry of the file that stays when ids shift: lemma, part
 * of speech and the source's, and which of the entries alike it is.
 */
export const entryNames = (client: Database): EntryNames => {
  const names = new Map<number, string>();
  const ids = new Map<string, number>();
  const alike = new Map<string, number>();
  for (const { id, lemma, pos, sourcePos } of client
    .query<{ id: number; lemma: string; pos: string; sourcePos: string }, []>(
      "SELECT id, lemma, pos, source_pos AS sourcePos FROM entries ORDER BY id",
    )
    .all()) {
    const kind = `${lemma}\t${pos}\t${sourcePos}`;
    const n = (alike.get(kind) ?? 0) + 1;
    alike.set(kind, n);
    names.set(id, `${kind}#${n}`);
    ids.set(`${kind}#${n}`, id);
  }
  return {
    // An id with no entry keeps its number, so it names nothing in another build.
    nameOf: (id) => names.get(id) ?? `?${id}`,
    idOf: (name) => ids.get(name),
  };
};

/** Result fields that hold an entry id. */
const ID_FIELDS = new Set(["id", "entryId", "entry_id"]);

/** `result` with every entry id in it as the entry's name. */
const named = (result: unknown, names: EntryNames): unknown =>
  Array.isArray(result)
    ? result.map((row) => named(row, names))
    : result !== null && typeof result === "object"
      ? Object.fromEntries(
          Object.entries(result).map(([field, value]) => [
            field,
            ID_FIELDS.has(field) && typeof value === "number"
              ? names.nameOf(value)
              : value,
          ]),
        )
      : result;

const digestOf = (result: unknown, names: EntryNames): string =>
  Bun.hash(JSON.stringify(named(result, names)) ?? "undefined").toString(36);

/**
 * The parameters of `sql` that are entry ids, by position: one id
 * (`e.id = ?1`) or a JSON list of them (`id IN (SELECT value FROM
 * json_each(?1))`).
 */
const idParams = new Map<
  string,
  { readonly one: ReadonlySet<number>; readonly list: ReadonlySet<number> }
>();
const idParamsOf = (sql: string) => {
  let found = idParams.get(sql);
  if (found === undefined) {
    const at = (pattern: RegExp) =>
      new Set([...sql.matchAll(pattern)].map((m) => Number(m[1]) - 1));
    found = {
      one: at(/(?:\b|_)id\s*=\s*\?(\d+)/gi),
      list: at(
        /(?:\b|_)id\s+IN\s*\(\s*SELECT\s+value\s+FROM\s+json_each\(\?(\d+)\)/gi,
      ),
    };
    idParams.set(sql, found);
  }
  return found;
};

/** `args` with their entry ids as names, as JSON. */
const namedParams = (
  sql: string,
  args: ReadonlyArray<unknown>,
  names: EntryNames,
): string => {
  const { one, list } = idParamsOf(sql);
  if (one.size === 0 && list.size === 0) return JSON.stringify(args);
  return JSON.stringify(
    args.map((arg, i) =>
      one.has(i)
        ? names.nameOf(arg as number)
        : list.has(i)
          ? JSON.stringify(
              (JSON.parse(arg as string) as Array<number>).map(names.nameOf),
            )
          : arg,
    ),
  );
};

/** Named parameters as the ids of `names`' file, or undefined when an entry isn't in it. */
const idParamsFor = (
  sql: string,
  params: string,
  names: EntryNames,
): Array<unknown> | undefined => {
  const { one, list } = idParamsOf(sql);
  const args = JSON.parse(params) as Array<unknown>;
  let missing = false;
  const idOf = (name: string) => {
    const id = names.idOf(name);
    if (id === undefined) missing = true;
    return id;
  };
  const concrete = args.map((arg, i) =>
    one.has(i)
      ? idOf(arg as string)
      : list.has(i)
        ? JSON.stringify((JSON.parse(arg as string) as Array<string>).map(idOf))
        : arg,
  );
  return missing ? undefined : concrete;
};

const run = (
  statement: unknown,
  method: string,
  args: ReadonlyArray<unknown>,
): unknown => {
  const result = (
    statement as Record<string, (...args: ReadonlyArray<unknown>) => unknown>
  )[method]!(...args);
  // An iterator is read through, so its rows can be digested.
  return method === "iterate" ? [...(result as Iterable<unknown>)] : result;
};

/**
 * `read` made again on `client`'s file, whose entries `names` names: the
 * digest of what it returns now, or undefined when it is about an entry the
 * file no longer has.
 */
export const recheck = (
  client: Database,
  names: EntryNames,
  read: Read,
): string | undefined => {
  const args = idParamsFor(read.sql, read.params, names);
  return args === undefined
    ? undefined
    : digestOf(run(client.query(read.sql), read.method, args), names);
};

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
 * before, which keep their ids and digests. One log per process: values
 * kept in caches carry the ids of the log that filled them.
 */
export const logReads = (
  client: Database,
  known: ReadonlyArray<Read> = [],
): ReadLog => {
  const names = entryNames(client);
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
      const original = methods[method];
      if (typeof original !== "function") continue;
      methods[method] = (...args: Array<unknown>) => {
        statements++;
        const raw: unknown = original.apply(statement, args);
        // An iterator is read through, so its rows can be digested.
        const result =
          method === "iterate" ? [...(raw as Iterable<unknown>)] : raw;
        const params = namedParams(sql, args, names);
        const key = keyOf(sql, method, params);
        let id = ids.get(key);
        if (id === undefined) {
          id = reads.length;
          reads.push({ sql, method, params, digest: digestOf(result, names) });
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
