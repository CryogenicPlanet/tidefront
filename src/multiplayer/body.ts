import { Data, Effect, Stream } from "effect";

export class BodyTooLarge extends Data.TaggedError("BodyTooLarge") {}
export class ReadFailed extends Data.TaggedError("ReadFailed")<{
  readonly cause: unknown;
}> {}

// Stream owns the iterator so early rejection also stops the producer.
// Keep byte counts independent of UTF-8 character and chunk boundaries.
export const readBody = Effect.fn("Http.readBody")(function* (
  body: AsyncIterable<Uint8Array>,
  limit: number,
) {
  const chunks: Uint8Array[] = [];
  const size = yield* Stream.fromAsyncIterable(
    body,
    (cause) => new ReadFailed({ cause }),
  ).pipe(
    Stream.runFoldEffect(
      () => 0,
      (offset, chunk) => {
        const end = offset + chunk.byteLength;
        if (end > limit) return Effect.fail(new BodyTooLarge());
        if (chunk.byteLength > 0) chunks.push(chunk);
        return Effect.succeed(end);
      },
    ),
  );
  if (size === 0) return "";
  if (chunks.length === 1) return new TextDecoder().decode(chunks[0]);
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
});
