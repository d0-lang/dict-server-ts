<p align="center"><img src="docs/logo.svg" width="96" height="96" alt="DaDict logo"></p>

<h1 align="center">DaDict server</h1>

<p align="center">
Public server: <code>https://server.dadict.com</code> — add it in DaDict<br>
<a href="https://server.dadict.com/privacy">Privacy policy</a> · <a href="https://server.dadict.com/terms">Terms</a> · <a href="#run-your-own">Run your own</a> · <a href="https://github.com/d0-lang/protocol">Protocol</a>
</p>

Click a word, get explanation in English, context aware:

- **Phrases**: `Kraft` in *Das Gesetz **tritt** morgen **in Kraft*** → *in Kraft treten*, "to come into force"
- **Separable verbs**: `fand` in *Die Sitzung **fand** gestern **statt*** → *stattfinden*
- **Compounds, split into their parts**: `Rettungsfonds` → `Rettung` + `s` + `Fonds`, with entries for `Rettung` and `Fonds`
- **Whole words in text without spaces**: `食` in *寿司を食べました* → *食べる*

Server uses the [d0 lookup protocol](https://github.com/d0-lang/protocol), so any client that support it can use this server.

## Languages

**Arabic · German · Spanish · French · Italian · Japanese · Korean · Latvian · Polish · Russian · Ukrainian · Chinese**, each explained in English, from the English [Wiktionary](https://en.wiktionary.org/); for Japanese, most meanings and the words Wiktionary lacks come from [JMdict](https://www.edrdg.org/jmdict/j_jmdict.html), for Korean, most meanings and the words Wiktionary lacks from the National Institute of Korean Language's [Basic Korean Dictionary](https://krdict.korean.go.kr/) (한국어기초사전), for Latvian, the forms of words whose page has no table from [Tēzaurs.lv](https://tezaurs.lv/), and for Arabic (Modern Standard), forms and the words Wiktionary lacks from [Camel Morph MSA](https://github.com/CAMeL-Lab/camel_morph). Latvian is also **explained in Latvian**, for advanced learners (`lv_lv`): Tēzaurs.lv's definitions and examples. **English is explained in English** (`en_en`): common words first in plain words, from the [Simple English Wiktionary](https://simple.wiktionary.org/), then everything from Wiktionary, both with examples. Answers come with pronunciation (IPA, and recordings from Wikimedia Commons where there are any) and links to the pages the entries come from.

## Run your own

You need Docker and about 2 GB of memory for all the languages: about 1.5 GB once it runs, and more while it starts. The word analyzers of Japanese and Korean take about 600 MB each; `LANGUAGES` in `.env` leaves languages out.

```bash
mkdir dict-server && cd dict-server
curl -LO https://github.com/d0-lang/dict-server-ts/releases/latest/download/compose.yaml
docker compose up -d
```

The first start downloads the release's dictionaries (about 400 MB) and checks them against its checksums. Then the server answers at `http://127.0.0.1:3000`, on this machine only. Point your client at it. 

> If you want other people using your deployment, check out [Going public](#going-public).

- **Settings** go in a `.env` file next to `compose.yaml` (see [Settings](#settings)), then `docker compose up -d` again.
- **Updating**: download a newer release's `compose.yaml` and `docker compose up -d`. The new image fetches its own dictionaries.
- **Your server's key** is created on the first start and kept in the `identity` volume.

  ```bash
  docker compose cp server:/app/identity/identity.json ./identity-backup.json
  ```

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `SERVER_NAME` | `dict poc` | The name clients show for your server. |
| `LANGUAGES` | every dictionary in `data/` | The pairs to serve, joined by commas: `de_en,pl_en`. Leaving out `ja_en` saves about 600 MB. |
| `CONTEXT` | `true` | Accept the sentence around a word. Your privacy policy has to say so. |
| `INCLUDE_LEGAL` | `false` | Send your privacy policy and terms. Off, clients tell users your server is for testing only. |
| `PRIVACY_FILE`, `TOS_FILE` | the templates in `legal/` | Your privacy policy and terms, as Markdown. |
| `PRIVACY_LINK`, `TOS_LINK` | `example.invalid` | Where they're published. The server shows them itself at `/privacy` and `/terms`, so these can be `https://<your server>/privacy` and `/terms`. |
| `PRIVACY_CHANGE`, `TOS_CHANGE` | none | A short summary of the last change, shown with the notice. At most 500 characters. |
| `VERIFICATION_URLS` | `example.invalid` | Where you post news about your server, joined by commas. Clients show it if your key ever changes, so it shouldn't be on the server itself. |
| `REPORT_URL` | none | A page where users report a wrong or missing answer. The server adds its release as `version`. |
| `NEW_SOURCE` | none | Your server's new address, when it moves. Clients that check in here move there with the same key; keep the old address up until they have. |
| `LOG_REQUESTS` | `true` | Write a line for every request: time, method, path, status. Off, the server logs only a request it failed (a 5xx), for a proxy in front that keeps its own log. |
| `PORT` | `3000` | The port inside the container, or of `bun run dev`. With Docker, change `DICT_PORT` instead. |
| `IDENTITY_FILE` | `data/identity.json` | Where the key is kept. Docker keeps it in the `identity` volume. |
| `DATA_DIR` | `data` | Where the dictionaries are. |

With Docker, `DICT_PORT` sets the port on your machine (default 3000), and `DICT_VERSION` the release to run.

## Going public

- **Legal texts.** Copy `legal/privacy.example.md` and `legal/terms.example.md`, fill them in, and turn `INCLUDE_LEGAL` on. [`legal/README.md`](legal/README.md) says what to fill in, and what your setup has to do for the texts to be true, such as what your proxy may log. Settle them before you go public: any change makes every client pause until its user has seen it.
- **The key.** Back it up, and keep it for as long as the server runs.

## Development

You need [Bun](https://bun.sh).

```bash
bun install
cp .env.example .env
bun run import --lang pl   # builds data/pl_en.sqlite from the Wiktionary dump, a 3 GB download
bun run dev
bun run test               # needs no dictionaries
```

| Document | About |
| --- | --- |
| [docs/development.md](docs/development.md) | The repo's layout, running from source, the endpoints, logs, tests, Docker builds |
| [docs/architecture.md](docs/architecture.md) | How the code is laid out, and where a new rule goes |
| [docs/importer.md](docs/importer.md) | How a dictionary is built from Wiktionary, and what gets in |
| [docs/lookups.md](docs/lookups.md) | How a lookup finds headwords, ranks them, splits compounds and uses the sentence |
| [CONTRIBUTING.md](CONTRIBUTING.md) | What helps most, and how to send a change |

Releases are built in CI: every language is imported from a stored, dated copy of the Wiktionary dump, checked, and published with the image ([docs/importer.md](docs/importer.md#dump-snapshots)).

## Licence

The code is under the [MIT licence](LICENSE). The dictionaries are built from Wiktionary, written by its contributors, and are under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The Japanese one also uses [JMdict](https://www.edrdg.org/jmdict/j_jmdict.html), the property of the [Electronic Dictionary Research and Development Group](https://www.edrdg.org/), used under its [licence](https://www.edrdg.org/edrdg/licence.html) (CC BY-SA 4.0). The Korean one also has entries from the [Basic Korean Dictionary](https://krdict.korean.go.kr/) (한국어기초사전) by the [National Institute of Korean Language](https://www.korean.go.kr/) (NIKL), adapted (shortened, and some senses merged or left out): its meanings replace Wiktionary's where both have a word, in an entry that keeps Wiktionary's headword, forms, pronunciation and some of its examples, and it adds words Wiktionary lacks; each such entry links to its page there; their text is under [CC BY-SA 2.0 KR](https://creativecommons.org/licenses/by-sa/2.0/kr/). Its pronunciation recordings and pictures are not included; an entry's page has them. The Latvian one also takes word forms from [Tēzaurs.lv](https://tezaurs.lv/), the Dictionary and Thesaurus of Latvian by the [AI Lab](https://ailab.lv/) of the Institute of Mathematics and Computer Science, University of Latvia, used under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/): a word whose Wiktionary page has no table gets Tēzaurs' forms (not its negated forms, comparatives or the declined forms of participles). The Latvian–Latvian one (`lv_lv`) is adapted from Tēzaurs.lv alone, under the same licence: its entries, definitions, shown examples (without their citations) and forms, with usage labels written before the definitions, pointing definitions given the meaning of the word they point at, and words the importer spells (participles, verbal nouns, diminutives) explained in Latvian; dialect and old words without a part of speech, names, affixes and hidden examples are left out; each entry links to its page there. The Arabic one also uses [Camel Morph MSA](https://github.com/CAMeL-Lab/camel_morph) v1.0, © 2024 by New York University Abu Dhabi, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/): words Wiktionary lacks, with its short English meanings, each entry linking to the project's page; the forms of words Wiktionary has, and a meaning where Wiktionary only says "verbal noun of"; and how common each word is in text, which sets the order of entries. Its phonology, segmentation and names never seen in text are left out. The English–English one (`en_en`) also uses the [Simple English Wiktionary](https://simple.wiktionary.org/), written by its contributors, under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/): where both have a word, its definitions and examples come first, in an entry with Wiktionary's other definitions after them (those that say the same are left out) and Wiktionary's headword, forms and pronunciation, which links to both pages; senses that only name another word's form are left out, usage labels are written before the definitions, and slang and rare senses go last. Quotations from books, in Wiktionary's entries, are left out. In French, Spanish, Italian and Russian, what tells a word's part of speech in a sentence (`languages/*/partOfSpeech.model`: weights, no text) was learned from [Universal Dependencies](https://universaldependencies.org/) treebanks, by their annotators: French [GSD](https://github.com/UniversalDependencies/UD_French-GSD), [ParisStories](https://github.com/UniversalDependencies/UD_French-ParisStories) and [Rhapsodie](https://github.com/UniversalDependencies/UD_French-Rhapsodie), Spanish [GSD](https://github.com/UniversalDependencies/UD_Spanish-GSD), Italian [ParlaMint](https://github.com/UniversalDependencies/UD_Italian-ParlaMint) and [TWITTIRO](https://github.com/UniversalDependencies/UD_Italian-TWITTIRO), Russian [GSD](https://github.com/UniversalDependencies/UD_Russian-GSD) and [Taiga](https://github.com/UniversalDependencies/UD_Russian-Taiga) under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/); Spanish [AnCora](https://github.com/UniversalDependencies/UD_Spanish-AnCora) and Italian [MarkIT](https://github.com/UniversalDependencies/UD_Italian-MarkIT) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The files under `languages/` (grammar lines, settings and those weights) are CC BY-SA 4.0 too. Pronunciation recordings are files on Wikimedia Commons, each under its own licence.
