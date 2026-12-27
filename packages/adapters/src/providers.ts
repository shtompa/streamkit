import { parseSseStream, readTextChunks } from "./sse.ts";

export type StreamSource = Response | ReadableStream<Uint8Array> | AsyncIterable<string>;

function safeJsonParse(raw: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Extracts text deltas from OpenAI Chat Completions and Responses API SSE streams.
 * Stops cleanly on `[DONE]`.
 */
export async function* fromOpenAI(source: StreamSource): AsyncGenerator<string, void, undefined> {
  for await (const ev of parseSseStream(source)) {
    const payload = ev.data.trim();
    if (!payload) continue;
    if (payload === "[DONE]") return;

    const json = safeJsonParse(payload);
    if (!json) continue;

    // Chat Completions API: choices[0].delta.content
    const choices = json.choices;
    if (Array.isArray(choices) && choices.length > 0) {
      const first = choices[0] as Record<string, unknown>;
      const delta = first?.delta as Record<string, unknown> | undefined;
      if (typeof delta?.content === "string" && delta.content.length > 0) {
        yield delta.content;
        continue;
      }
    }

    // Responses API: { type: "response.output_text.delta", delta: "..." }
    if (json.type === "response.output_text.delta" && typeof json.delta === "string") {
      yield json.delta;
    }
  }
}

/**
 * Extracts text deltas from Anthropic Messages API SSE streams.
 * Optionally wraps `thinking_delta` events inside `<think>...</think>` blocks.
 */
export async function* fromAnthropic(
  source: StreamSource,
  options: { includeThinking?: boolean } = {},
): AsyncGenerator<string, void, undefined> {
  const includeThinking = options.includeThinking ?? true;
  let insideThinking = false;

  for await (const ev of parseSseStream(source)) {
    const payload = ev.data.trim();
    if (!payload) continue;

    const json = safeJsonParse(payload);
    if (!json) continue;

    if (json.type === "content_block_start" && includeThinking) {
      const block = json.content_block as Record<string, unknown> | undefined;
      if (block?.type === "thinking") {
        insideThinking = true;
        yield "<think>\n";
      }
      continue;
    }

    if (json.type === "content_block_stop" && insideThinking) {
      insideThinking = false;
      yield "\n</think>\n\n";
      continue;
    }

    if (json.type === "content_block_delta") {
      const delta = json.delta as Record<string, unknown> | undefined;
      if (delta?.type === "text_delta" && typeof delta.text === "string") {
        yield delta.text;
      } else if (
        includeThinking &&
        delta?.type === "thinking_delta" &&
        typeof delta.thinking === "string"
      ) {
        yield delta.thinking;
      }
    }
  }

  if (insideThinking) {
    yield "\n</think>\n\n";
  }
}

/**
 * Extracts text deltas from Google Gemini `streamGenerateContent` SSE streams.
 */
export async function* fromGemini(source: StreamSource): AsyncGenerator<string, void, undefined> {
  for await (const ev of parseSseStream(source)) {
    const payload = ev.data.trim();
    if (!payload || payload === "[DONE]") continue;

    const json = safeJsonParse(payload);
    if (!json) continue;

    const candidates = json.candidates;
    if (!Array.isArray(candidates) || candidates.length === 0) continue;

    const content = (candidates[0] as Record<string, unknown>)?.content as
      | Record<string, unknown>
      | undefined;
    const parts = content?.parts;
    if (!Array.isArray(parts)) continue;

    for (const part of parts) {
      const text = (part as Record<string, unknown>)?.text;
      if (typeof text === "string" && text.length > 0) {
        yield text;
      }
    }
  }
}

/**
 * Extracts text deltas from Ollama newline-delimited JSON (NDJSON) streams
 * (`/api/chat` and `/api/generate`).
 */
export async function* fromOllama(source: StreamSource): AsyncGenerator<string, void, undefined> {
  const chunks: AsyncIterable<string> =
    source instanceof Response || source instanceof ReadableStream
      ? readTextChunks(source)
      : source;

  let buffer = "";
  for await (const chunk of chunks) {
    buffer += chunk.replace(/\r\n/g, "\n");
    let nlIdx = buffer.indexOf("\n");
    while (nlIdx !== -1) {
      const line = buffer.slice(0, nlIdx).trim();
      buffer = buffer.slice(nlIdx + 1);
      if (line) {
        const json = safeJsonParse(line);
        if (json) {
          const message = json.message as Record<string, unknown> | undefined;
          if (typeof message?.content === "string" && message.content.length > 0) {
            yield message.content;
          } else if (typeof json.response === "string" && json.response.length > 0) {
            yield json.response;
          }
          if (json.done === true) return;
        }
      }
      nlIdx = buffer.indexOf("\n");
    }
  }

  const tail = buffer.trim();
  if (tail) {
    const json = safeJsonParse(tail);
    if (json) {
      const message = json.message as Record<string, unknown> | undefined;
      if (typeof message?.content === "string" && message.content.length > 0) {
        yield message.content;
      } else if (typeof json.response === "string" && json.response.length > 0) {
        yield json.response;
      }
    }
  }
}
