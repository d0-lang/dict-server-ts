Default to Bun for install, run, and TypeScript. Use Effect 4 APIs from the `effect` package — HTTP and Schema live there, not in the old `@effect/platform` HTTP stack.

The protocol the server implements is `../protocol/PROTOCOL.md` ([d0-lang/protocol](https://github.com/d0-lang/protocol/blob/main/PROTOCOL.md)).

## Layout

Bun workspaces: `apps/server` (`@dict/server`), `apps/importer` (`@dict/importer`), `packages/core` (`@dict/core`, the dictionary file format both share). The importer and the server import each other only through `@dict/core` (the server's tests may use the importer); `boundaries.test.ts` enforces it. Per-language data lives in `languages/<lang>/`: a language's settings go in its `language.toml`, not in TypeScript constants. After changing the `Language` schema (`packages/core/src/language.ts`, one file per section in `language/`), run `bun run spec`.

## Bun

- `bun <file>` instead of `node`
- `bun install` instead of npm/yarn/pnpm
- `bun run dev` (`bun --hot apps/server/src/index.ts`) for the HTTP server; run every script from the repo root
- Bun loads `.env` automatically

Do not add Express or Hono. Serve with `HttpRouter.toWebHandler` + `Bun.serve`.

## Effect 4

Read the docs shipped with the installed package before inventing APIs (installs are per workspace, so the package is under `apps/server/node_modules/effect/`):

- `apps/server/node_modules/effect/AGENTS.md` — coding style (`Effect.fn`, services, Layers, Schema)
- `apps/server/node_modules/effect/ai-docs/src/51_http-server/` — HttpApi, handlers, `toWebHandler`, `HttpApiTest`
- `apps/server/node_modules/effect/ai-docs/src/09_testing/` — `@effect/vitest`

Prefer `effect/unstable/httpapi` and `effect/unstable/http`. Effect is the shell (HTTP, config, keys, loading, CLIs); lookup and import steps stay plain synchronous functions, no `Effect` inside them. Sign `/v1/get-meta` over the **exact JSON body bytes** (do not re-serialize after signing).

## Tests

Use Vitest + `@effect/vitest` (`it.effect`, `layer(...)`, `HttpApiTest`), not `bun:test`.

Code is split by step and feature, not by language; a language turns features on in its `language.toml`. [docs/architecture.md](docs/architecture.md) is the map: what each step does, in order, and where a new rule goes. A lookup is read by one of two readers: a language with an analyzer (`context.analyzer`) by `lookup/analyzed/`, every other by `lookup/spaced/`; both start from `lookup/word/`, and `paths.test.ts` keeps the two readers from importing each other. Tests sit next to their feature, one file per language where the cases are language-specific (`phrases.ru.test.ts`), on the in-memory dictionaries in `apps/server/src/lookup/testing/<language>.ts`.

```sh
bun run test
```

## A new data source

A new source of entries, recordings or links (a supplement, a new site an entry links to), or a source used in a new way (its senses replacing or merged into Wiktionary's, rewritten), is a legal change too. Besides `SOURCES` in `apps/server/src/lookup/common/sources.ts`, credit it in the README, CONTRIBUTING and the release notes (`.github/workflows/release-candidate.yml`), in `legal/terms.example.md` (author, licence, how we changed it), and in `legal/privacy.example.md` when a link or recording goes to a new site. The public server's own copies live in the infra repo (`legal/next/`, its README's "Changing a legal text"): changing them pauses every client once, so switch them with the release that ships the source.

## Issues and PRs

Issues and PRs follow the templates in `.github/` (`ISSUE_TEMPLATE/`, `PULL_REQUEST_TEMPLATE.md`; `PULL_REQUEST_TEMPLATE/language.md` for a language) and stay as short as the template.
