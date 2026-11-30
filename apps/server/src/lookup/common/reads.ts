/**
 * What each lookup reads from its dictionary file. Only the corpus dump
 * logs it (`apps/server/eval/lookup-dump.ts`): after a new build, it runs
 * every logged read again and replays just the lookups whose reads now
 * return other rows. With the same code, a lookup depends on nothing else
 * in the file, so the others answer as before.
 *
 * A cache that keeps rows across lookups must let its reads count for every
 * lookup it serves, or a lookup that hits it would seem to read nothing: a
 * value kept per key is built with `keptReads` and `readAgain` on each hit.
 * An index built once per file (the phrase index, compound stems) is read
 * whole, so a change anywhere in it would seem to touch every lookup:
 * instead it is built with `indexBuild`, whose reads aren't logged, and
 * asked only through questions made with `fileIndex`, each logged as a read
 * of its own (`index phrases by word`, `kraft`) with a digest of the answer.
 * To check it again, the dump builds the index from the new file and asks
 * the same question. `reads.test.ts` checks that every lookup reads the
 * same with its caches warm as with all of them cold, and that a lookup
 * whose reads give the same in a changed dictionary answers the same.
 * Without a log (the server, the tests), these only run what they are given.
 *
 * Entry ids are numbered in extract order, so one entry more or less early
 * in a new build shifts the ids of all after it. A lookup uses an id only to
 * fetch its entry, to tell two entries apart and to order them, never for
 * its number, and the order stays. So the log names each entry instead
 * (`Hund NOUN noun #1`), in what reads return and in what they are given,
 * and a read is the same in two builds when it is about the same entries.
 */
import type { Database } from "bun:sqlite";
import type { DictionaryDb } from "@dict/core/DictionaryDb";
import type { Language } from "@dict/core/language";

/** Ids of reads in a `ReadLog`. */
export type Reads = ReadonlyArray<number>;

type Tracker = {
  readonly add: (reads: Iterable<number>) => void;
  readonly gather: <V>(compute: () => V) => {
    readonly value: V;
    readonly reads: Reads;
  };
  readonly unlogged: <V>(compute: () => V) => V;
  readonly index: (name: string, key: string, answer: () => unknown) => void;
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

/**
 * `compute`, which builds an index once per file from reads that aren't
 * logged: a lookup reads the index only through its `fileIndex` questions.
 */
export const indexBuild = <V>(compute: () => V): V =>
  tracker === undefined ? compute() : tracker.unlogged(compute);

/** How to ask a file's index again: build it, ask, and describe the answer for its digest. */
const questions = new Map<
  string,
  (db: DictionaryDb, language: Language, key: string) => unknown
>();

/**
 * A question to an index built once per file (`build`), asked by a key.
 * Each answer is logged as a read of its own, described by `describe` for
 * its digest (by default as it is): what a lookup depends on, while the
 * rest of the index isn't. The question is the only way lookups should read
 * the index.
 */
export const fileIndex = <I, A>(
  name: string,
  build: (db: DictionaryDb, language: Language) => I,
  ask: (index: I, key: string) => A,
  describe: (answer: A) => unknown = (answer) => answer,
): ((index: I, key: string) => A) => {
  questions.set(name, (db, language, key) =>
    describe(ask(build(db, language), key)),
  );
  return (index, key) => {
    const answer = ask(index, key);
    tracker?.index(name, key, () => describe(answer));
    return answer;
  };
};

/** The statement a question to an index is logged as. */
const INDEX = "index ";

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

/** Fields that hold an entry id, and those that hold a list of them. */
const ID_FIELDS = new Set(["id", "entryId", "entry_id"]);
const ID_LIST_FIELDS = new Set(["entryIds"]);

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
              : ID_LIST_FIELDS.has(field) && Array.isArray(value)
                ? value.map((id) =>
                    typeof id === "number" ? names.nameOf(id) : id,
                  )
                : named(value, names),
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
 * `read` made again on `db`'s file, whose entries `names` names: the digest
 * of what it returns now, or undefined when it is about an entry the file
 * no longer has, or a question to an index this code doesn't have.
 */
export const recheck = (
  db: DictionaryDb,
  language: Language,
  names: EntryNames,
  read: Read,
): string | undefined => {
  if (read.sql.startsWith(INDEX)) {
    const question = questions.get(read.sql.slice(INDEX.length));
    if (question === undefined) return undefined;
    const [key] = JSON.parse(read.params) as [string];
    return digestOf(question(db, language, key), names);
  }
  const client = db.$client;
  const args = idParamsFor(read.sql, read.params, names);
  return args === undefined
    ? undefined
    : digestOf(run(client.query(read.sql), read.method, args), names);
};

const METHODS = ["all", "get", "values", "iterate", "run"] as const;

export type ReadLog = {
  /** Every distinct read so far, by id. */
  readonly reads: ReadonlyArray<Read>;
  /** Reads made outside a lookup, which any lookup may depend on. */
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
  // By statement, then by method and parameters: a statement's text is the
  // same string each time, so it isn't joined and hashed again per read.
  const ids = new Map<string, Map<string, number>>();
  const idsOf = (sql: string) => {
    let found = ids.get(sql);
    if (found === undefined) {
      found = new Map();
      ids.set(sql, found);
    }
    return found;
  };
  reads.forEach((read, id) =>
    idsOf(read.sql).set(`${read.method}\u0000${read.params}`, id),
  );
  const file = new Set<number>();
  // The read sets being gathered: a lookup's and those of the values it
  // builds for caches, or the file's.
  let open: Array<Set<number>> = [file];
  let statements = 0;
  const add = (reads: Iterable<number>) => {
    for (const id of reads) for (const set of open) set.add(id);
  };
  /** The id of a read, logged with `digest` the first time. */
  const idOf = (
    sql: string,
    method: string,
    params: string,
    digest: () => string,
    known = idsOf(sql),
  ) => {
    const key = `${method}\u0000${params}`;
    let id = known.get(key);
    if (id === undefined) {
      id = reads.length;
      reads.push({ sql, method, params, digest: digest() });
      known.set(key, id);
    }
    return id;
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
    unlogged: (compute) => {
      const outer = open;
      open = [];
      try {
        return compute();
      } finally {
        open = outer;
      }
    },
    index: (name, key, answer) => {
      const id = idOf(`${INDEX}${name}`, "ask", JSON.stringify([key]), () =>
        digestOf(answer(), names),
      );
      for (const set of open) set.add(id);
    },
  };
  const logged = new WeakSet<object>();
  const log = <S extends object>(statement: S, sql: string): S => {
    if (logged.has(statement)) return statement;
    logged.add(statement);
    const methods = statement as unknown as Record<string, unknown>;
    const known = idsOf(sql);
    for (const method of METHODS) {
      const original = methods[method];
      if (typeof original !== "function") continue;
      methods[method] = (...args: Array<unknown>) => {
        statements++;
        const raw: unknown = original.apply(statement, args);
        // An iterator is read through, so its rows can be digested.
        const result =
          method === "iterate" ? [...(raw as Iterable<unknown>)] : raw;
        const id = idOf(
          sql,
          method,
          namedParams(sql, args, names),
          () => digestOf(result, names),
          known,
        );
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
