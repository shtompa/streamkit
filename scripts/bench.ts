import { performance } from "node:perf_hooks";
import { createStreamParser } from "../packages/core/src/index.ts";

const SECTIONS = 40;
const sampleSection = (idx: number): string =>
  [
    `## Section ${idx}`,
    "",
    `Streaming **bold** and *italic* with \`inline_code_${idx}\` and price \$${idx}.99 plus $x_${idx} + y$.`,
    "",
    "- [x] Parse incrementally",
    "- [ ] Keep **frozen** blocks stable",
    "  with indented continuation text",
    "",
    "| Col A | Col B | Col C |",
    "| :--- | :---: | ---: |",
    `| \`a | b\` | ${idx} | ok |`,
    "",
    "```ts",
    `export const value${idx} = ${idx} * 2;`,
    `console.log(value${idx});`,
    "```",
    "",
  ].join("\n");

const fullDocument = Array.from({ length: SECTIONS }, (_, i) => sampleSection(i)).join("\n");
// Split into ~4-character chunks to simulate fine-grained LLM token streaming
const chunks: string[] = [];
for (let i = 0; i < fullDocument.length; i += 4) {
  chunks.push(fullDocument.slice(i, i + 4));
}

const parser = createStreamParser();
const start = performance.now();
for (const chunk of chunks) {
  parser.push(chunk);
}
const finalSnapshot = parser.finish();
const elapsedMs = performance.now() - start;

console.log(`StreamKit Core Benchmark`);
console.log(`  Input size:    ${fullDocument.length.toLocaleString()} chars`);
console.log(`  Chunks pushed: ${chunks.length.toLocaleString()}`);
console.log(`  Blocks parsed: ${finalSnapshot.blocks.length}`);
console.log(`  Frozen blocks: ${finalSnapshot.frozenCount}`);
console.log(`  Total time:    ${elapsedMs.toFixed(2)} ms`);
console.log(`  Avg per chunk: ${(elapsedMs / chunks.length * 1000).toFixed(2)} µs`);
