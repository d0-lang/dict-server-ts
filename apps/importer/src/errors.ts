import { Console, Effect, Schema } from "effect";

export class ImportError extends Schema.TaggedError<ImportError>()(
  "ImportError",
  {
    message: Schema.String,
    cause: Schema.optional(Schema.Defect()),
  },
) {}

/** Build a `catch` handler that prefixes the cause with what was being done. */
export const importFailure = (message: string) => (cause: unknown) =>
  new ImportError({
    message: `${message}: ${cause instanceof Error ? cause.message : String(cause)}`,
    cause,
  });

/**
 * For a command line: print an `ImportError` as its message alone (the stack
 * trace says nothing about the input or flags) and exit with 1.
 */
export const reportImportError = <A, E, R>(self: Effect.Effect<A, E, R>) =>
  self.pipe(
    Effect.catchIf(
      (error): error is E & ImportError => error instanceof ImportError,
      (error) =>
        Console.error(error.message).pipe(
          Effect.andThen(
            Effect.sync(() => {
              process.exitCode = 1;
            }),
          ),
        ),
    ),
  );
