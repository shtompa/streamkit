import { test } from "node:test";
import assert from "node:assert/strict";
import {
  fromAnthropic,
  fromGemini,
  fromOllama,
  fromOpenAI,
  parseSseStream,
} from "../src/index.ts";
import { createStreamParser } from "../../core/src/index.ts";

function toReadableStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

async function collect<T>(iter: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of iter) out.push(item);
  return out;
}

test("parseSseStream handles split chunks, comments, metadata, and trailing event", async () => {
  const stream = toReadableStream([
    ": keep-alive\n",
    "id: 1\nevent: message\nda",
    "ta: hello\ndata: world\r\n\r\n",
    "retry: 1500\ndata: final",
  ]);
  const events = await collect(parseSseStream(stream));
  assert.deepEqual(events, [
    { id: "1", event: "message", data: "hello\nworld" },
    { retry: 1500, data: "final" },
  ]);
});

test("fromOpenAI handles Chat Completions and stops at [DONE]", async () => {
  const stream = toReadableStream([
    'data: {"choices":[{"delta":{"content":"# Hi"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":" **there"}}]}\n\n',
    'data: not-json\n\n',
    "data: [DONE]\n\n",
    'data: {"choices":[{"delta":{"content":"ignored"}}]}\n\n',
  ]);
  const chunks = await collect(fromOpenAI(stream));
  assert.deepEqual(chunks, ["# Hi", " **there"]);
});

test("fromOpenAI handles Responses API output_text.delta", async () => {
  const stream = toReadableStream([
    'data: {"type":"response.output_text.delta","delta":"Hello "}\n\n',
    'data: {"type":"response.output_text.delta","delta":"world"}\n\n',
    "data: [DONE]\n\n",
  ]);
  assert.deepEqual(await collect(fromOpenAI(stream)), ["Hello ", "world"]);
});

test("fromAnthropic extracts text and wraps thinking_delta blocks", async () => {
  const stream = toReadableStream([
    'data: {"type":"content_block_start","content_block":{"type":"thinking"}}\n\n',
    'data: {"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"Plan step"}}\n\n',
    'data: {"type":"content_block_stop"}\n\n',
    'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Answer."}}\n\n',
  ]);
  const chunks = await collect(fromAnthropic(stream));
  assert.deepEqual(chunks, ["<think>\n", "Plan step", "\n</think>\n\n", "Answer."]);

  const parser = createStreamParser();
  for (const chunk of chunks) parser.push(chunk);
  const snap = parser.finish();
  assert.deepEqual(
    snap.blocks.map((b) => b.type),
    ["thinking", "paragraph"],
  );
  assert.equal(snap.blocks[0].type, "thinking");
  assert.equal(snap.blocks[0].text, "Plan step");
});

test("fromAnthropic can omit thinking blocks when includeThinking is false", async () => {
  const stream = toReadableStream([
    'data: {"type":"content_block_start","content_block":{"type":"thinking"}}\n\n',
    'data: {"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"hidden"}}\n\n',
    'data: {"type":"content_block_stop"}\n\n',
    'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Visible"}}\n\n',
  ]);
  assert.deepEqual(await collect(fromAnthropic(stream, { includeThinking: false })), ["Visible"]);
});

test("fromGemini extracts text from candidates content parts", async () => {
  const stream = toReadableStream([
    'data: {"candidates":[{"content":{"parts":[{"text":"One "},{"text":"two"}]}}]}\n\n',
    'data: {"candidates":[{"content":{"parts":[{"text":"three"}]}}]}\n\n',
  ]);
  assert.deepEqual(await collect(fromGemini(stream)), ["One ", "two", "three"]);
});

test("fromOllama handles NDJSON chat and generate formats and stops on done", async () => {
  const chat = toReadableStream([
    '{"message":{"content":"Hi "}}\n{"mess',
    'age":{"content":"Ollama"}}\n{"done":true}\n{"message":{"content":"ignored"}}\n',
  ]);
  assert.deepEqual(await collect(fromOllama(chat)), ["Hi ", "Ollama"]);

  const generate = toReadableStream([
    '{"response":"Gen "}\n',
    '{"response":"text","done":true}\n',
  ]);
  assert.deepEqual(await collect(fromOllama(generate)), ["Gen ", "text"]);
});
