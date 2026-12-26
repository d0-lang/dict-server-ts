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
    beget: "begotten",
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
    crosscut: "crosscut",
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
    foretell: "foretold",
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
    mistake: "mistaken",
    misunderstand: "misunderstood",
    outdo: "outdone",
    overcome: "overcome",
    oversleep: "overslept",
    overtake: "overtaken",
    overthrow: "overthrown",
    pay: "paid",
    put: "put",
    quit: "quit",
    read: "read",
    redo: "redone",
    recut: "recut",
    redraw: "redrawn",
    reread: "reread",
    reset: "reset",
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
    sit: "sat",
    sink: "sunk",
    slay: "slain",
    sleep: "slept",
    slide: "slid",
    slit: "slit",
    sow: "sown",
    speak: "spoken",
    spend: "spent",
    spin: "spun",
    spit: "spat",
    split: "split",
    spread: "spread",
    stand: "stood",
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
    retell: "retold",
    wake: "woken",
    tear: "torn",
    tell: "told",
    think: "thought",
    throw: "thrown",
    thrust: "thrust",
    tread: "trodden",
    unbind: "unbound",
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
    withstand: "withstood",
    wring: "wrung",
    write: "written",
  }),
);

/** Verbs of more than one syllable that double their final consonant too: stressed on it, or made of a verb that does. */
const DOUBLED: ReadonlySet<string> = new Set(
  `
  abet abhor abut acquit admit allot annul babysit befit beget begin bespit
  commit compel confer control crosscut debug defer demob deter dispel distil
  disinter embed emit enrol equip excel expel extol forbid forget fulfil impel incur infer instil
  inter kidnap occur offset omit outbid outfit outrun outstrip outwit patrol
  permit prefer propel rebel rebut recur recut refer refit regret reman remit
  repel rerun reset submit transfer transmit transship typeset underpin
  unplug unwrap unzip upset waterlog zigzag
`
    .trim()
    .split(/\s+/u),
);

/** The verb as `-ed` and `-ing` follow it: `stop` → `stopp`, `panic` → `panick`. */
const beforeEnding = (verb: string): string => {
  if (/[^aeiou]ic$/u.test(verb)) return `${verb}k`;
  const oneSyllable = /^(?:[^aeiou]*|[^aeiou]*qu)[aeiou][bdfgklmnprtvz]$/u.test(
    verb,
  );
  return oneSyllable || DOUBLED.has(verb) ? `${verb}${verb.at(-1)}` : verb;
};

/** The past participle of an English verb: `use` → `used`, `make` → `made`. */
export const pastParticiple = (verb: string): string => {
  const irregular = IRREGULAR.get(verb);
  if (irregular !== undefined) return irregular;
  if (/[^aeiou]y$/u.test(verb)) return `${verb.slice(0, -1)}ied`;
  if (verb.endsWith("e")) return `${verb}d`;
  return `${beforeEnding(verb)}ed`;
};

/** Verbs whose `-ing` form without the `e` is another verb's (`singing`), or reads as one. */
const KEEPS_E = /^(?:binge|singe|swinge|tinge)$/u;

/** `use` → `using`, `lie` → `lying`, `stop` → `stopping`. */
export const gerund = (verb: string): string => {
  if (verb.endsWith("ie")) return `${verb.slice(0, -2)}ying`;
  if (/[^eoy]e$/u.test(verb) && verb !== "be" && !KEEPS_E.test(verb))
    return `${verb.slice(0, -1)}ing`;
  return `${beforeEnding(verb)}ing`;
};

/** How many of the other word's meanings are said. */
const SAID = 2;

/** Verbs in `-ly`; any other such word is an adverb before the verb (`to temporarily suspend`). */
const VERBS_IN_LY =
  /^(?:ally|apply|belly|bully|comply|dally|fly|imply|multiply|rally|rely|reply|sally|sully|supply|tally)$/u;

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
      if (verb === undefined) return [];
      const [adverb, main, after = ""] =
        /ly$/u.test(verb) && !VERBS_IN_LY.test(verb)
          ? [`${verb} `, ...(/^ ([a-z]+)(.*)$/u.exec(rest)?.slice(1) ?? [])]
          : ["", verb, rest];
      return main === undefined ? [] : [`${adverb}${made(main)}${after}`];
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
  ["clever", ["cleverer", "cleverest"]],
  ["narrow", ["narrower", "narrowest"]],
  ["dry", ["drier", "driest"]],
]);
/** Words of one syllable compared with `more`. */
const WITH_MORE =
  /^(?:known|main|chief|real|right|wrong|just|fun|mere|nearby|pliable|like|prompt|apt|due|ill|dual|joint|moot|sole|single|daily|only|\w+(?:ed|ic|ing|ish|ous|ent|ant|[^st]able|ible))$/u;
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

/**
 * English adjectives that don't end like one. The meanings of an adjective are
 * often a noun (`віко́нний` "window"), of which no adverb or comparative is made
 * ("windowly", "windower").
 */
const PLAIN_ADJECTIVES: ReadonlySet<string> = new Set(
  `
  able abrupt abstract absurd acid adept adult airtight aloof amber amiss
  ample angry antique apt arid astute austere awake awkward bad badly bald
  bankrupt bare barren benign big bitter black blank blase bleak blind blond
  blonde bloody blue blunt bold bossy brave brief bright brisk brittle broad
  broken brown bulky bumpy busy calm candid canny cheap chic chief chubby
  civil clean clear clever close cloudy clumsy coarse cold common compact
  complete complex concise concrete cool correct corrupt cosy covert cozy
  cranky crazy crisp crooked cross crowded cruddy crude cruel cunning curious
  curt cute daft dainty damp dark dead deaf dear decent deep definite deft
  demure dense dim dire direct dirty discreet dishonest distinct diverse
  divine dizzy drunk drunken dry due dull dumb dusty eager early easy elder
  elite empty entire equal evil exact exotic expert explicit exquisite extinct
  extreme faint fair false far fashionable fast fat faulty favorite favourite
  fierce filthy fine finite firm fit flat fluffy fluid foamy foggy fond
  foreign foul frail frank free frequent fresh friendly frigid frothy frozen
  full funny fussy gaunt genteel gentle genuine giddy glad gloomy golden good
  grand grave gray greasy great greedy green grey grim gross grown-up guilty
  hairy handsome handy happy hard harsh hasty haughty healthy hearty heavy
  hefty hidden high hoarse hollow holy honest hot huge humble humid hungry icy
  ideal idle ill immense immodest imprecise impure inanimate incomplete inept
  inert infinite inner innocent insane insecure insincere intact intense
  intimate itchy joint juicy junior keen kind known lame large late lavish lazy lean lengthy light little lively livid lofty lone
  lonely long loose loud lousy low loyal lucid lucky lush mad main manifest
  mature mean meek merry messy mighty mild minor minute misty modern modest
  moist moot morbid muddy murky mute naive naked narrow nasty naughty near
  neat needy new nice nimble noble noisy noxious nude obscene obscure obsolete
  obtuse odd often old open opposite orange outer overt pale paltry perfect
  petty pink pious placid plain plump polite pompous poor popular porous posh
  precise pretty private profound prompt proper proud puffy pure purple quaint
  quick quiet rainy random rapid rare rash raw ready real red remote rich
  right rigid ripe risky robust rocky roomy rotten rough round rude rusty sad
  safe salty sane savage savvy scarce scary secret secure seldom senior serene
  severe sexy shabby shaggy shallow sharp short showy shy sick silent silky
  silly silvery simple sincere single skilled skinny slack sleek sleepy
  slender slick slim slimy slippery sloppy slow sly small smart smelly smooth
  snowy snug sober soft sole solemn solid soon sordid sore sorry sound sour
  sovereign spare sparse spicy splendid spooky squalid stale standard starry
  steady steep stern sticky stiff stingy stolen stolid stony stormy stout
  straight strange strict strong stubborn stupid sturdy subtle sudden sullen
  sultry sunny super superb supple supreme sure surreal sweaty sweet swift
  swollen tacky tall tame tangy tart tasty tender tense thick thin thirsty
  thorny tidy tight timid tiny tolerant top torrid touchy tough tricky trivial
  true ugly uncanny unclean unclear unequal uneven unfair unfit unhappy
  unhealthy unique unjust unkind unknown unlucky unready unripe unsafe
  unsteady unsure untrue unwell upset urban urgent utmost vague vain vast vile
  violet virile vivid warm wary wavy weak wealthy weary weird well well-known
  wet white whole wicked wide widespread wild windy wise witless witty wooden
  woody worldwide worthy wrong yellow young
`
    .trim()
    .split(/\s+/u),
);
const ENDS_LIKE_ADJECTIVE =
  /(?:[^aeiou]al|ial|ual|ic|ous|ful|less|[ai]ble|ive|ent|ant|ary|ory|ish|ed|ing|ate|[ui]lar|ular|some|like|esque|ern|ane|ile|ese|ian|ly|worthy)$/u;
/** Nouns and verbs that end like one. */
const NO_ADJECTIVE =
  /(?:[^aeiou]ment|plant|component|constituent)$|^(?:crocodile|jackal|carbohydrate|automobile|civilian|resident|nonresident|outpatient|trial|chant|some|state|estate|plate|date|gate|rate|mate|debate|template|certificate|candidate|graduate|delegate|carbonate|anniversary|boundary|summary|diary|commentary|documentary|vocabulary|visionary|estuary|canary|spent|metal|animal|hospital|capital|crystal|journal|festival|signal|material|music|public|plastic|fabric|traffic|cement|parliament|government|garment|payment|department|equipment|experiment|student|parent|accident|event|cent|rent|talent|agent|client|plant|elephant|restaurant|giant|infant|merchant|tenant|olive|archive|detective|factory|history|memory|laboratory|territory|theory|story|victory|category|dictionary|library|secretary|january|february|salary|missionary|bed|seed|speed|wedding|building|king|ring|spring|string|wing|evening|morning|chocolate|climate|pirate|fish|dish|fly|only|reply|supply|belly|jelly|family|assembly|italy|textile|mobile|file|mile|missile|crane|plane|membrane|hurricane|table|cable|vegetable|bible|ceiling|sewing|cooking|swimming|singing|dancing|hunting|fishing|shopping|training|banking|marketing|advertising|engineering|printing|heating|lighting|planting|landing|parking|reading|writing|teaching)$/u;

/** Whether an adverb or a comparative can be made of a meaning: `loud`, `well known`, not `window`. */
const isAdjective = (meaning: string): boolean => {
  if (/-scale$/u.test(meaning)) return true;
  const last = meaning.split(/[ -]/u).at(-1) ?? "";
  return (
    /^(?!in |of |at |with )[a-z]+(?:[ -][a-z]+)*$/u.test(meaning) &&
    (PLAIN_ADJECTIVES.has(last) ||
      (ENDS_LIKE_ADJECTIVE.test(last) && !NO_ADJECTIVE.test(last)))
  );
};

/**
 * `made` of the adjectives in the first of the `;`-separated senses, or in the
 * second where that is a noun (`army; military`): one more is another meaning
 * (`familiar; acquainted`).
 */
const ofAdjectives = (
  meanings: string,
  made: (adjective: string) => string | undefined,
): string | undefined => {
  for (const sense of meanings
    .replace(/\([^()]*\)/gu, "")
    .split(";")
    .slice(0, 2)) {
    const all = sense
      .split(",")
      .map((part) => part.trim())
      .filter(isAdjective)
      .flatMap((part) => made(part) ?? []);
    const said = [...new Set(all)].slice(0, SAID);
    if (said.length > 0) return said.join(", ");
  }
  return undefined;
};

/** `new, recent` → `newer, more recent`; nothing where the meanings are compared already. */
const degrees = (
  word: "more" | "most",
  meanings: string,
): string | undefined => {
  const first = meanings.split(/[,;]/u)[0]?.trim() ?? "";
  return COMPARED.test(first) && !NOT_COMPARED.test(first)
    ? undefined
    : ofAdjectives(meanings, (part) => compare(word, part));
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
  ["large-scale", "on a large scale"],
  ["full-scale", "on a full scale"],
  ["average", "on average"],
  ["ill", "unwell"],
  ["true", "truly"],
  ["due", "duly"],
]);

/** Adjectives no adverb in `-ly` is made of, colours mostly. */
const NO_ADVERB =
  /^(?:amber|blond|blonde|brown|chic|drunken|edible|elite|moot|navy|orange|pink|purple|tan|unwell|violet|wooden)$/u;

/** Adjectives in `-ly` made of another adjective. */
const ADJECTIVES_IN_LY =
  /^(?:cleanly|deadly|elderly|kindly|likely|lively|lonely|lowly|poorly|sickly|unlikely)$/u;

/** Whether a word in `-ly` is an adverb already: `loudly`, `happily`, `gently`, not `friendly`. */
const isAdverb = (word: string): boolean =>
  word.endsWith("ly") &&
  !ADJECTIVES_IN_LY.test(word) &&
  // `gentle`, not `bodile` of `bodily`, which only ends like an adjective.
  (PLAIN_ADJECTIVES.has(word.replace(/ly$/u, "le")) ||
    /[ai]bly$/u.test(word) ||
    [
      word.slice(0, -2),
      word.replace(/ily$/u, "y"),
      word.replace(/ally$/u, ""),
    ].some((adjective) => adjective !== word && isAdjective(adjective)));

/** `loud` → `loudly`, `funny` → `funnily`, `friendly` → `in a friendly way`; `loudly` stays. */
const adverb = (adjective: string): string | undefined => {
  if (NO_ADVERB.test(adjective)) return undefined;
  if (isAdverb(adjective)) return adjective;
  const known = ADVERBS.get(adjective);
  if (known !== undefined) return known;
  if (/(?:-.*(?<!ic)|ly|ing|like|ish|ed|ern)$/u.test(adjective)) {
    return `in ${/^[aeiou]/u.test(adjective) ? "an" : "a"} ${adjective} way`;
  }
  if (/[^aeiou]y$/u.test(adjective)) return `${adjective.slice(0, -1)}ily`;
  if (/[^aeiou]le$/u.test(adjective)) return `${adjective.slice(0, -1)}y`;
  if (/ic$/u.test(adjective)) return `${adjective}ally`;
  if (/ll$/u.test(adjective)) return `${adjective}y`;
  return `${adjective}ly`;
};

/** `loud, noisy` → `loudly, noisily`: of the meanings that are one word. */
const adverbs = (meanings: string): string | undefined =>
  ofAdjectives(meanings, (part) =>
    part.includes(" ") ? undefined : adverb(part),
  );

/**
 * The meaning of a word whose gloss opens with `opening` ("passive of
 * використо́вувати"), from the `meanings` of the word it names; undefined
 * where the kind or the meanings give none, or they are its own already ("to
 * be used"). None for a reflexive, which may be a passive, the verb done to
 * oneself or a meaning of its own (`ла́ятися` "to swear", from "to scold").
 */
export const madeMeaning = (
  opening: string,
  meanings: string,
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
  if (!words.includes("passive")) return undefined;
  const done = participles(meanings);
  if (done.length === 0) return undefined;
  if (kind === "passive") return done.map((one) => `to be ${one}`).join(", ");
  if (!words.includes("participle")) return undefined;
  // `зро́блено`: said of nobody, it is the sentence's verb.
  return words.includes("impersonal")
    ? done.map((one) => `was ${one}`).join(", ")
    : done.join(", ");
};
