import { Effect } from "effect";

/**
 * The metadata's `report_url` (the protocol, Reports): the page where users
 * report a wrong or missing answer, from `REPORT_URL`. A client adds `word`,
 * `lang` and `client` to it as query parameters, so the page should read them.
 * The server adds `version`, its `release`, unless the URL already names one.
 * Undefined when unset; fails unless it is an absolute `https` URL.
 */
export const reportUrl = (
  value: string | undefined,
  release?: string | undefined,
) => {
  if (value === undefined) return Effect.succeed(undefined);
  const url = URL.parse(value);
  if (url?.protocol !== "https:") {
    return Effect.fail(
      new Error(
        `REPORT_URL=${value}: not an absolute https URL, which clients require`,
      ),
    );
  }
  if (release === undefined || url.searchParams.has("version")) {
    return Effect.succeed(value);
  }
  url.searchParams.set("version", release);
  return Effect.succeed(url.href);
};
