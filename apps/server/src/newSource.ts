import { Effect } from "effect";

/**
 * The address in the protocol's domain move, from `NEW_SOURCE`. Undefined when
 * unset; fails unless it is an absolute `http` or `https` URL (clients refuse
 * a move from https to http themselves).
 */
export const newSource = (value: string | undefined) => {
  if (value === undefined) return Effect.succeed(undefined);
  const url = URL.parse(value);
  if (url?.protocol !== "https:" && url?.protocol !== "http:") {
    return Effect.fail(
      new Error(`NEW_SOURCE=${value}: not an absolute http(s) URL`),
    );
  }
  return Effect.succeed(value);
};
