import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  createStreamParser,
  healInlineMarkdown,
  parseInlineMarkdown,
} from "../src/index.ts";

type GoldenCase = {
  name: string;
  chunks: string[];
  expectedBlockTypes: string[];
  expectedLastBlock: Record<string, unknown>;
};

const fixturesPath = resolve(import.meta.dirname, "../../../fixtures/streaming-cases.json");
const goldenCases = JSON.parse(readFileSync(fixturesPath, "utf8")) as GoldenCase[];

for (const tc of goldenCases) {
  test(`golden fixture: ${tc.name}`, () => {
    const parser = createStreamParser();
    let snapshot = parser.getSnapshot();
    for (const chunk of tc.chunks) {
      snapshot = parser.push(chunk);
    }

    assert.deepEqual(
      snapshot.blocks.map((b) => b.type),
      tc.expectedBlockTypes,
    );

    const last = snapshot.blocks[snapshot.blocks.length - 1] as Record<string, unknown>;
    for (const [key, expectedVal] of Object.entries(tc.expectedLastBlock)) {
      assert.deepEqual(last[key], expectedVal, `Mismatch on field "${key}"`);
    }
  });
}

test("healInlineMarkdown closes dangling inline markers with LIFO stack", () => {
  assert.equal(healInlineMarkdown("Hello **wor"), "Hello **wor**");
  assert.equal(healInlineMarkdown("Use `const x"), "Use `const x`");
  assert.equal(healInlineMarkdown("Use ``a `b"), "Use ``a `b``");
  assert.equal(healInlineMarkdown("Wait *ital"), "Wait *ital*");
  assert.equal(healInlineMarkdown("Old ~~strike"), "Old ~~strike~~");
  assert.equal(healInlineMarkdown("Both ***hi"), "Both ***hi***");
  assert.equal(healInlineMarkdown("*a **b"), "*a **b***");
  assert.equal(healInlineMarkdown("**a *b"), "**a *b***");
  assert.equal(healInlineMarkdown("See [Docs](https://ex"), "See Docs");
  assert.equal(healInlineMarkdown("Img ![alt](https://ex"), "Img ");
  assert.equal(healInlineMarkdown("Cost $100 or $5.99"), "Cost $100 or $5.99");
  assert.equal(healInlineMarkdown("Math $a + b"), "Math $a + b$");
  assert.equal(healInlineMarkdown("Ignore \\*lit"), "Ignore \\*lit");
  assert.equal(healInlineMarkdown("Ignore \\**lit"), "Ignore \\**lit*");
  assert.equal(healInlineMarkdown("Keep foo_bar_baz intact"), "Keep foo_bar_baz intact");
  assert.equal(healInlineMarkdown("Heal _under"), "Heal _under_");
  assert.equal(healInlineMarkdown("Heal __double"), "Heal __double__");
});

test("parseInlineMarkdown handles nested strong/emphasis and underscores", () => {
  assert.deepEqual(parseInlineMarkdown("**bold *ital***"), [
    {
      type: "strong",
      children: [
        { type: "text", value: "bold " },
        { type: "emphasis", children: [{ type: "text", value: "ital" }] },
      ],
    },
  ]);

  assert.deepEqual(parseInlineMarkdown("hi _world_ and __bold__ and foo_bar_baz"), [
    { type: "text", value: "hi " },
    { type: "emphasis", children: [{ type: "text", value: "world" }] },
    { type: "text", value: " and " },
    { type: "strong", children: [{ type: "text", value: "bold" }] },
    { type: "text", value: " and foo_bar_baz" },
  ]);
});

test("single trailing newline does not prematurely freeze multi-line blocks", () => {
  const cases: Array<[string, string, string, string]> = [
    ["list", "- one\n", "- two\n", "list"],
    ["blockquote", "> line 1\n", "> line 2\n", "blockquote"],
    ["table", "| A | B |\n| --- | --- |\n| 1 | 2 |\n", "| 3 | 4 |\n", "table"],
    ["paragraph", "hello\n", "world\n", "paragraph"],
  ];

  for (const [label, c1, c2, expectedType] of cases) {
    const parser = createStreamParser();
    const s1 = parser.push(c1);
    assert.equal(s1.frozenCount, 0, `${label} should not freeze on single trailing newline`);
    const s2 = parser.push(c2);
    assert.equal(s2.blocks.length, 1, `${label} should remain a single block across newline chunk`);
    assert.equal(s2.blocks[0].type, expectedType);
  }
});

test("parseInlineMarkdown produces lightweight cross-platform AST", () => {
  const nodes = parseInlineMarkdown("Hi **bold** and `x` and [Docs](https://a.dev) and $e^x$");
  assert.deepEqual(nodes, [
    { type: "text", value: "Hi " },
    { type: "strong", children: [{ type: "text", value: "bold" }] },
    { type: "text", value: " and " },
    { type: "code", value: "x" },
    { type: "text", value: " and " },
    {
      type: "link",
      label: "Docs",
      url: "https://a.dev",
      children: [{ type: "text", value: "Docs" }],
    },
    { type: "text", value: " and " },
    { type: "math", tex: "e^x" },
  ]);
});

test("parseInlines option attaches inline AST to text-bearing blocks", () => {
  const parser = createStreamParser({ parseInlines: true });
  const snap = parser.push("# Hello **world**\n\n- *item*");
  assert.equal(snap.blocks[0].type, "heading");
  assert.deepEqual(snap.blocks[0].inlines, [
    { type: "text", value: "Hello " },
    { type: "strong", children: [{ type: "text", value: "world" }] },
  ]);
  assert.equal(snap.blocks[1].type, "list");
  assert.deepEqual(snap.blocks[1].itemInlines, [
    [{ type: "emphasis", children: [{ type: "text", value: "item" }] }],
  ]);
});

test("incremental freezing preserves object references and IDs across pushes", () => {
  const parser = createStreamParser();
  const s1 = parser.push("# Title\n\nFirst para\n\n");
  assert.equal(s1.frozenCount, 2);
  const frozenHeading = s1.blocks[0];
  const frozenPara = s1.blocks[1];

  const s2 = parser.push("Second streaming ");
  assert.equal(s2.frozenCount, 2);
  assert.strictEqual(s2.blocks[0], frozenHeading);
  assert.strictEqual(s2.blocks[1], frozenPara);
  assert.equal(s2.blocks[0].id, "block-0");
  assert.equal(s2.blocks[1].id, "block-1");
  assert.equal(s2.blocks[2].id, "block-2");

  const s3 = parser.push("para");
  assert.strictEqual(s3.blocks[0], frozenHeading);
  assert.strictEqual(s3.blocks[1], frozenPara);
  assert.equal(s3.blocks[2].type, "paragraph");
  assert.equal(s3.blocks[2].text, "Second streaming para");
});

test("handles CRLF split across chunk boundaries", () => {
  const parser = createStreamParser();
  parser.push("# Hi\r");
  const snap = parser.push("\n\r\nBody");
  assert.deepEqual(
    snap.blocks.map((b) => b.type),
    ["heading", "paragraph"],
  );
  assert.equal(snap.blocks[0].type, "heading");
  assert.equal(snap.blocks[0].text, "Hi");
});

test("finish marks all blocks complete and reset clears state", () => {
  const parser = createStreamParser();
  parser.push("# Title\n\nBody text");
  const done = parser.finish();

  assert.equal(done.isComplete, true);
  assert.equal(done.frozenCount, done.blocks.length);
  assert.ok(done.blocks.every((b) => b.isComplete));

  parser.reset();
  const empty = parser.getSnapshot();
  assert.equal(empty.blocks.length, 0);
  assert.equal(empty.raw, "");
  assert.equal(empty.isComplete, false);
  assert.equal(empty.frozenCount, 0);
});
