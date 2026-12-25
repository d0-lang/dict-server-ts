/**
 * What a word made from another means, in English, for glosses that only name
 * the other (`import.meaningsFirst`): "past passive participle of
 * використа́ти: to use" is "used", "comparative degree of нови́й: new" is
 * "newer", "verbal noun of чита́ти: to read" is "reading", "adverb of
 * гучни́й: loud" is "loudly". A reader who doesn't know the language's grammar
 * reads "to use" or "new" there.
 */

/** Past participles that aren't the verb with `-ed`; one word may stand in several verbs (`set off`). */
const IRREGULAR: ReadonlyMap<string, string> = new Map(
  Object.entries({
    be: "been",
    arise: "arisen",
    awake: "awakened",
    bear: "borne",
    beat: "beaten",
    become: "become",
    begin: "begun",
    bend: "bent",
    bet: "bet",
    bid: "bid",
    bind: "bound",
    bite: "bitten",
    bleed: "bled",
    blow: "blown",
    break: "broken",
    breed: "bred",
    bring: "brought",
    broadcast: "broadcast",
    build: "built",
    burst: "burst",
    buy: "bought",
    cast: "cast",
    catch: "caught",
    choose: "chosen",
    cling: "clung",
    come: "come",
    cost: "cost",
    creep: "crept",
    cut: "cut",
    deal: "dealt",
    dig: "dug",
    do: "done",
    draw: "drawn",
    drink: "drunk",
    drive: "driven",
    eat: "eaten",
    fall: "fallen",
    feed: "fed",
    feel: "felt",
    fight: "fought",
    find: "found",
    fling: "flung",
    fly: "flown",
    forbid: "forbidden",
    foresee: "foreseen",
    forget: "forgotten",
    forgive: "forgiven",
    freeze: "frozen",
    get: "got",
    give: "given",
    go: "gone",
    grind: "ground",
    grow: "grown",
    hang: "hung",
    have: "had",
    hear: "heard",
    hide: "hidden",
    hit: "hit",
    hold: "held",
    hurt: "hurt",
    keep: "kept",
    know: "known",
    lay: "laid",
    lead: "led",
    leave: "left",
    lend: "lent",
    let: "let",
    light: "lit",
    lose: "lost",
    make: "made",
    mean: "meant",
    meet: "met",
    mislead: "misled",
    misunderstand: "misunderstood",
    overcome: "overcome",
    overtake: "overtaken",
    overthrow: "overthrown",
    pay: "paid",
    put: "put",
    quit: "quit",
    read: "read",
    redo: "redone",
    remake: "remade",
    repay: "repaid",
    rewrite: "rewritten",
    rend: "rent",
    rebuild: "rebuilt",
    ride: "ridden",
    ring: "rung",
    run: "run",
    say: "said",
    see: "seen",
    seek: "sought",
    sell: "sold",
    send: "sent",
    set: "set",
    sew: "sewn",
    shake: "shaken",
    shed: "shed",
    shine: "shone",
    shoot: "shot",
    show: "shown",
    shrink: "shrunk",
    shut: "shut",
    sing: "sung",
    sink: "sunk",
    slay: "slain",
    sleep: "slept",
    slide: "slid",
    slit: "slit",
    sow: "sown",
    speak: "spoken",
    spend: "spent",
    spin: "spun",
    split: "split",
    spread: "spread",
    steal: "stolen",
    stick: "stuck",
    sting: "stung",
    strew: "strewn",
    strike: "struck",
    string: "strung",
    swear: "sworn",
    sweep: "swept",
    swell: "swollen",
    swim: "swum",
    swing: "swung",
    take: "taken",
    teach: "taught",
    tear: "torn",
    tell: "told",
    think: "thought",
    throw: "thrown",
    thrust: "thrust",
    tread: "trodden",
    undergo: "undergone",
    understand: "understood",
    undertake: "undertaken",
    undo: "undone",
    uphold: "upheld",
    upset: "upset",
    wear: "worn",
    weave: "woven",
    weep: "wept",
    win: "won",
    wind: "wound",
    withdraw: "withdrawn",
    withhold: "withheld",
    wring: "wrung",
    write: "written",
  }),
);

/** Verbs of more than one syllable stressed on the last, which double their final consonant too. */
const DOUBLED = /(?:mit|fer|cur|pel|rol|fil|quip|bat|bet|ter|gin|get|tol)$/u;
const NOT_DOUBLED =
  /^(?:suffer|offer|differ|enter|alter|filter|master|foster|bolster|scatter|shatter|flatter|utter|matter|butter|limit|vomit|combat|acrobat|pilfer|administer|register|encounter|counter|plaster|cluster|muster|water|better|litter|barter|falter|halter|loiter|totter|fetter|pester|fester|minister|monitor|target|market|budget|profil|forget|ticket|blanket|picket|pocket)$/u;

/** The verb with its last consonant twice, where an ending makes it so: `stop` → `stopp`. */
const doubles = (verb: string): string => {
  const oneSyllable = /^[^aeiou]*[aeiou][bdfgklmnprtvz]$/u.test(verb);
  const doubled =
    oneSyllable ||
    (DOUBLED.test(verb) &&
      !NOT_DOUBLED.test(verb) &&
      /[^aeiou][aeiou][bcdfgklmnprtvz]$/u.test(verb));
  return doubled ? `${verb}${verb.at(-1)}` : verb;
};

/** The past participle of an English verb: `use` → `used`, `make` → `made`. */
export const pastParticiple = (verb: string): string => {
  const irregular = IRREGULAR.get(verb);
  if (irregular !== undefined) return irregular;
  if (/[^aeiou]y$/u.test(verb)) return `${verb.slice(0, -1)}ied`;
  if (verb.endsWith("e")) return `${verb}d`;
  return `${doubles(verb)}ed`;
};

/** `use` → `using`, `lie` → `lying`, `stop` → `stopping`. */
export const gerund = (verb: string): string => {
  if (verb.endsWith("ie")) return `${verb.slice(0, -2)}ying`;
  if (/[^eoy]e$/u.test(verb) && verb !== "be") return `${verb.slice(0, -1)}ing`;
  return `${doubles(verb)}ing`;
};

/** How many of the other word's meanings are said. */
const SAID = 2;

/** `to use, to utilize (something)` → `used`, `utilized` with `pastParticiple`; nothing where one is no plain verb. */
const eachVerb = (
  meanings: string,
  made: (verb: string) => string,
): ReadonlyArray<string> =>
  meanings
    .replace(/\([^()]*\)/gu, "")
    .split(/[,;]/u)
    .flatMap((part) => {
      const [, verb, rest = ""] =
        /^\s*to ([a-z]+)((?: [a-z'’-]+)*)\s*$/u.exec(part) ?? [];
      return verb === undefined ? [] : [`${made(verb)}${rest}`];
    });

/** "to be angry", "to get tired": nothing is done to anyone. */
const NO_PASSIVE = /^(?:been|got|become|had|begun|gone|come)\b/u;

const participles = (meanings: string): ReadonlyArray<string> =>
  eachVerb(meanings, pastParticiple)
    .filter((one) => !NO_PASSIVE.test(one))
    .slice(0, SAID);

/** An English comparative or superlative: Wiktionary said what the word means. */
const COMPARED =
  /\b(?:more|most|less|least|better|best|worse|worst|further|farthest|rather|sooner|later|latest|\p{L}{2,}(?:er|est))\b/u;
/** Plain words that only end like one. */
const NOT_COMPARED =
  /^(?:bitter|clever|eager|proper|sober|tender|slender|inner|outer|upper|other|silver|honest|modest|sincere|over|under|together|ever|never|super)$/u;

/** Adjectives and adverbs whose comparative and superlative are other words. */
const DEGREES: ReadonlyMap<string, readonly [string, string]> = new Map([
  ["good", ["better", "best"]],
  ["well", ["better", "best"]],
  ["bad", ["worse", "worst"]],
  ["badly", ["worse", "worst"]],
  ["far", ["further", "furthest"]],
  ["much", ["more", "most"]],
  ["many", ["more", "most"]],
  ["little", ["smaller", "smallest"]],
  ["dry", ["drier", "driest"]],
]);
/** Words of one syllable compared with `more`. */
const WITH_MORE =
  /^(?:real|right|wrong|just|fun|mere|nearby|pliable|like|prompt|apt|due|\w+ed)$/u;
/** One syllable (`old`, `close`), or two ending in `-y` (`happy`, not `quickly`). */
const ENDS_IN_ER =
  /^(?:[^aeiou]*[aeiou]+[^aeiouy]*e?|(?:[^aeiou]*[aeiou]+[^aeiou]+|[^aeiou]+)y)$/u;

/** `new` → `newer`, `important` → `more important`. */
const compare = (word: "more" | "most", plain: string): string => {
  const known = DEGREES.get(plain);
  if (known !== undefined) return known[word === "more" ? 0 : 1];
  if (
    !ENDS_IN_ER.test(plain) ||
    WITH_MORE.test(plain) ||
    /[^aeiou]ly$/u.test(plain)
  )
    return `${word} ${plain}`;
  const stem = plain.endsWith("e")
    ? plain.slice(0, -1)
    : plain.endsWith("y") && !/[aeiou]y$/u.test(plain)
      ? `${plain.slice(0, -1)}i`
      : /^[^aeiou]*[aeiou][bdgmnt]$/u.test(plain)
        ? `${plain}${plain.at(-1)}`
        : plain;
  return `${stem}${word === "more" ? "er" : "est"}`;
};

/** `new, recent` → `newer, more recent`; nothing where the meanings are compared already. */
const degrees = (
  word: "more" | "most",
  meanings: string,
): string | undefined => {
  const parts = meanings
    .replace(/\([^()]*\)/gu, "")
    .split(/[,;]/u)
    .map((part) => part.trim())
    .filter((part) => part !== "");
  const first = parts[0];
  if (
    first === undefined ||
    (COMPARED.test(first) && !NOT_COMPARED.test(first))
  )
    return undefined;
  return parts
    .slice(0, SAID)
    .map((part) => compare(word, part))
    .join(", ");
};

/** Adjectives whose adverb isn't the adjective with `-ly`. */
const ADVERBS: ReadonlyMap<string, string> = new Map([
  ["good", "well"],
  ["fast", "fast"],
  ["hard", "hard"],
  ["early", "early"],
  ["late", "late"],
  ["long", "for a long time"],
  ["far", "far"],
  ["near", "near"],
  ["high", "high"],
  ["low", "low"],
  ["straight", "straight"],
  ["little", "a little"],
  ["much", "much"],
  ["daily", "daily"],
  ["weekly", "weekly"],
  ["monthly", "monthly"],
  ["yearly", "yearly"],
  ["public", "publicly"],
  ["whole", "wholly"],
  ["difficult", "with difficulty"],
  ["maximum", "at most"],
  ["minimum", "at least"],
  ["detailed", "in detail"],
]);

/** `loud` → `loudly`, `funny` → `funnily`, `friendly` → `in a friendly way`. */
const adverb = (adjective: string): string => {
  const known = ADVERBS.get(adjective);
  if (known !== undefined) return known;
  if (/(?:ly|ing|like|ish|ed)$/u.test(adjective)) {
    return `in ${/^[aeiou]/u.test(adjective) ? "an" : "a"} ${adjective} way`;
  }
  if (/[^aeiou]y$/u.test(adjective)) return `${adjective.slice(0, -1)}ily`;
  if (/[^aeiou]le$/u.test(adjective)) return `${adjective.slice(0, -1)}y`;
  if (/ic$/u.test(adjective)) return `${adjective}ally`;
  if (/ll$/u.test(adjective)) return `${adjective}y`;
  if (/ue$/u.test(adjective)) return `${adjective.slice(0, -1)}ly`;
  return `${adjective}ly`;
};

/** `loud, noisy` → `loudly, noisily`: of the meanings that are one word. */
const adverbs = (meanings: string): string | undefined => {
  const made = meanings
    .replace(/\([^()]*\)/gu, "")
    .split(/[,;]/u)
    .map((part) => part.trim())
    .filter((part) => /^[a-z]+(?:-[a-z]+)?$/u.test(part))
    .slice(0, SAID)
    .map(adverb);
  return made.length === 0 ? undefined : made.join(", ");
};

/**
 * The meaning of a word whose gloss opens with `opening` ("passive of
 * використо́вувати"), from the `meanings` of the word it names; undefined
 * where the kind or the meanings give none, or they are its own already ("to
 * be used"). A `perfective` verb's reflexive is mostly the verb done to
 * oneself or by itself (`припаркуватися` "to park"), so it says the verb's
 * meanings; an imperfective one's, of things, is a passive (`згадується`
 * "is mentioned").
 */
export const madeMeaning = (
  opening: string,
  meanings: string,
  perfective = false,
): string | undefined => {
  const kind = /^(.*?) of\s/iu.exec(opening)?.[1]?.toLowerCase();
  if (kind === undefined) return undefined;
  if (/^comparative(?: degree)?$/u.test(kind)) {
    return degrees("more", meanings);
  }
  if (/^superlative(?: degree)?$/u.test(kind)) {
    return degrees("most", meanings);
  }
  if (kind === "verbal noun") {
    const doing = eachVerb(meanings, gerund);
    return doing.length === 0 ? undefined : doing.join(", ");
  }
  if (kind === "adverb") return adverbs(meanings);
  const words = kind.split(" ");
  const reflexive = kind === "reflexive" && !perfective;
  if (!words.includes("passive") && !reflexive) return undefined;
  const done = participles(meanings);
  if (done.length === 0) return undefined;
  if (kind === "passive" || reflexive)
    return done.map((one) => `to be ${one}`).join(", ");
  if (!words.includes("participle")) return undefined;
  // `зро́блено`: said of nobody, it is the sentence's verb.
  return words.includes("impersonal")
    ? done.map((one) => `was ${one}`).join(", ")
    : done.join(", ");
};
