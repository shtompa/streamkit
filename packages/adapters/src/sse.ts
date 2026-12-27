export type SseEvent = {
  event?: string;
  data: string;
  id?: string;
  retry?: number;
};

export type TextStreamAdapter = (responseOrStream: Response | ReadableStream<Uint8Array>) => AsyncGenerator<string, void, undefined>;

/**
 * Converts a Web ReadableStream<Uint8Array> or fetch Response into an async
 * generator of decoded UTF-8 text chunks.
 */
export async function* readTextChunks(
  input: Response | ReadableStream<Uint8Array>,
): AsyncGenerator<string, void, undefined> {
  const stream = input instanceof Response ? input.body : input;
  if (!stream) return;

  const reader = stream.getReader();
  const decoder = new TextDecoder();
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const decoded = decoder.decode(value, { stream: true });
      if (decoded) yield decoded;
    }
    const tail = decoder.decode();
    if (tail) yield tail;
  } finally {
    reader.releaseLock();
  }
}

/**
 * Incremental Server-Sent Events (SSE) parser conforming to the standard
 * `event:` / `data:` / `id:` / `retry:` line protocol.
 */
export async function* parseSseStream(
  input: Response | ReadableStream<Uint8Array> | AsyncIterable<string>,
): AsyncGenerator<SseEvent, void, undefined> {
  const source: AsyncIterable<string> =
    input instanceof Response || input instanceof ReadableStream
      ? readTextChunks(input)
      : input;

  let buffer = "";
  let event: string | undefined;
  let dataLines: string[] = [];
  let id: string | undefined;
  let retry: number | undefined;

  const flush = (): SseEvent | null => {
    if (dataLines.length === 0 && !event && !id && retry === undefined) {
      return null;
    }
    const item: SseEvent = { data: dataLines.join("\n") };
    if (event !== undefined) item.event = event;
    if (id !== undefined) item.id = id;
    if (retry !== undefined) item.retry = retry;
    event = undefined;
    dataLines = [];
    id = undefined;
    retry = undefined;
    return item;
  };

  for await (const chunk of source) {
    buffer += chunk.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    let newlineIdx = buffer.indexOf("\n");
    while (newlineIdx !== -1) {
      const line = buffer.slice(0, newlineIdx);
      buffer = buffer.slice(newlineIdx + 1);

      if (line === "") {
        const flushed = flush();
        if (flushed) yield flushed;
      } else if (!line.startsWith(":")) {
        const colonIdx = line.indexOf(":");
        const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
        let value = colonIdx === -1 ? "" : line.slice(colonIdx + 1);
        if (value.startsWith(" ")) value = value.slice(1);

        if (field === "data") dataLines.push(value);
        else if (field === "event") event = value;
        else if (field === "id") id = value;
        else if (field === "retry") {
          const parsed = Number.parseInt(value, 10);
          if (!Number.isNaN(parsed)) retry = parsed;
        }
      }

      newlineIdx = buffer.indexOf("\n");
    }
  }

  // Handle trailing event without final blank line
  if (buffer.length > 0 && buffer.startsWith("data:")) {
    let value = buffer.slice(5);
    if (value.startsWith(" ")) value = value.slice(1);
    dataLines.push(value);
  }
  const trailing = flush();
  if (trailing) yield trailing;
}
