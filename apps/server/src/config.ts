import { existsSync, readdirSync } from "node:fs";
import { Context, Layer } from "effect";

/**
 * Where the dictionary files live, one `<pair>.sqlite` per language pair.
 * Relative to the working directory: run the server from the repo root.
 */
export const DATA_DIR = process.env["DATA_DIR"]?.trim() || "data";

const PAIR_FILE = /^([a-z]{2,3}_[a-z]{2,3})\.sqlite$/;

/**
 * This file runs as it is written. A release image runs the server bundled
 * into one file (Dockerfile), and no setting can change that.
 */
const FROM_SOURCE = import.meta.url.endsWith("/config.ts");

/**
 * Whether the server prints why lookups open where they do, which prints what
 * people look up. Never in a release image, whatever its environment says:
 * `EXPLAIN` counts only for a server run from its source, and not where a
 * release is named, even by an empty `DICT_RELEASE`.
 */
const explains = (): boolean =>
  FROM_SOURCE &&
  process.env["DICT_RELEASE"] === undefined &&
  envBool("EXPLAIN", false);

/**
 * The pairs with a dictionary file in `dir`, sorted. Used when `LANGUAGES` is
 * unset; the importer's `<out>.tmp` files and other files don't match.
 */
export const discoverLanguages = (dir = DATA_DIR): ReadonlyArray<string> =>
  existsSync(dir)
    ? readdirSync(dir)
        .flatMap((file) => {
          const pair = PAIR_FILE.exec(file)?.[1];
          return pair === undefined ? [] : [pair];
        })
        .sort()
    : [];

export type AppConfigValues = {
  readonly port: number;
  readonly name: string;
  readonly languages: ReadonlyArray<string>;
  /**
   * Send the `legal` section. Off: clients tell users the server is for
   * testing only. On without the settings below: the templates in `legal/`
   * and `example.invalid` links stand in, for trying the legal flow.
   */
  readonly includeLegal: boolean;
  /** Accept `context` on lookups and list the `context` feature. */
  readonly context: boolean;
  readonly verificationUrls: ReadonlyArray<string>;
  readonly privacyLink: string;
  readonly tosLink: string;
  /** The privacy policy's source text, as published at `privacyLink`; its sha256 is `privacy_hash`. */
  readonly privacyFile: string;
  /** The terms' source text, as published at `tosLink`; its sha256 is `tos_hash`. */
  readonly tosFile: string;
  readonly privacyChange: string | undefined;
  readonly tosChange: string | undefined;
  /** The page where users report a wrong or missing answer: `report_url`, left out when unset. */
  readonly reportUrl: string | undefined;
  /**
   * The release tag this image was built from (`DICT_RELEASE`, baked in by CI),
   * added to `report_url` as `version`. Unset outside a release image.
   */
  readonly release: string | undefined;
  /**
   * The address the server has moved to (the protocol, Domain move). Set,
   * `/v1/get-meta` answers `{ nonce, new_source }` in place of metadata and
   * clients move there with the same key; the other routes keep answering.
   */
  readonly newSource: string | undefined;
  readonly identityFile: string;
  /**
   * Write a line for every request (time, method, path, status). Off, only a
   * request that fails is logged, for a proxy in front that keeps its own log.
   */
  readonly logRequests: boolean;
  /**
   * Print why each lookup opens where it does (`EXPLAIN`, set by `bun run
   * dev`). That prints the sentence, which a server others use never may, so
   * a release image can't.
   */
  readonly explain: boolean;
};

const env = (name: string): string | undefined => {
  const value = process.env[name];
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

const envString = (name: string, fallback: string): string =>
  env(name) ?? fallback;

const envList = (
  name: string,
  fallback: ReadonlyArray<string>,
): ReadonlyArray<string> => {
  const value = env(name);
  if (value === undefined) {
    return fallback;
  }
  const items = value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  return items.length > 0 ? items : fallback;
};

const envBool = (name: string, fallback: boolean): boolean => {
  const value = env(name)?.toLowerCase();
  if (value === undefined) {
    return fallback;
  }
  if (["1", "true", "yes", "on"].includes(value)) {
    return true;
  }
  if (["0", "false", "no", "off"].includes(value)) {
    return false;
  }
  return fallback;
};

/** `LANGUAGES` when set, otherwise every dictionary file in `data/`. */
const languages = (): ReadonlyArray<string> => {
  const listed = envList("LANGUAGES", []);
  return listed.length > 0 ? listed : discoverLanguages();
};

export const loadConfig = (): AppConfigValues => ({
  port: Number(envString("PORT", "3000")),
  name: envString("SERVER_NAME", "dict poc"),
  languages: languages(),
  includeLegal: envBool("INCLUDE_LEGAL", false),
  context: envBool("CONTEXT", true),
  verificationUrls: envList("VERIFICATION_URLS", [
    "https://example.invalid/verify",
  ]),
  privacyLink: envString("PRIVACY_LINK", "https://example.invalid/privacy"),
  tosLink: envString("TOS_LINK", "https://example.invalid/tos"),
  privacyFile: envString("PRIVACY_FILE", "legal/privacy.example.md"),
  tosFile: envString("TOS_FILE", "legal/terms.example.md"),
  privacyChange: env("PRIVACY_CHANGE"),
  tosChange: env("TOS_CHANGE"),
  reportUrl: env("REPORT_URL"),
  release: env("DICT_RELEASE"),
  newSource: env("NEW_SOURCE"),
  identityFile: envString("IDENTITY_FILE", "data/identity.json"),
  logRequests: envBool("LOG_REQUESTS", true),
  explain: explains(),
});

export class AppConfig extends Context.Service<AppConfig, AppConfigValues>()(
  "server/config/AppConfig",
) {
  static readonly layer = Layer.sync(AppConfig, () =>
    AppConfig.of(loadConfig()),
  );
}
