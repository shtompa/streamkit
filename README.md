# StreamKit

Zero-dependency **streaming partial-Markdown parser and cross-platform AST specification** built for real-time LLM token streams across **Web (TypeScript/React), React Native, Kotlin/Compose (KMP), Flutter, and SwiftUI**.

One canonical specification and golden JSON test suite drives every platform implementation—preventing flickering markers, broken code fences, flashing tables, and `O(N²)` re-parsing on long streaming responses.

---

## Why StreamKit?

| Problem while streaming tokens | How StreamKit handles it |
|---|---|
| Unclosed `**bold`, `*italic`, `__bold`, `_italic`, `~~strike`, `` `code `` flicker raw markers | LIFO stack-based [`healInlineMarkdown()`](./packages/core/src/heal.ts) closes delimiters in nesting order (intraword-safe for `foo_bar_baz`) |
| Partial `[label](https://...` or `![alt](https://...` break layout | Strips incomplete link URL suffix to `label`; strips incomplete images until `)` arrives |
| Code fences split across chunks (`\`` then ```` `` ````) or 4-backtick fences | Tracks exact fence length (`N >= 3`) and hides partial closing backticks (`1..N-1`) while streaming |
| Partial tables (`\| Name \| Role \|\n\| --`), pipes in code, or column alignment | Emits `table` immediately, ignores `\|` inside backticks, unescapes `\\|`, and parses `align` (`left`/`center`/`right`) |
| Single trailing `\n` chunks split tables, lists, blockquotes, or paragraphs | Keeps multi-line blocks open until `\n\n`, a new block opener, or `finish()` |
| Task lists & indented continuations break list structure | Parses `[x]` / `[ ]` into `checked?: (boolean \| null)[]` and attaches indented continuation lines |
| Currency values (`$100`, `$5.99`) mistaken for inline math | Currency-safe `$` heuristic distinguishes prices from `$x + y$` and `$$...$$` display math |
| `<think>...</think>` leaks mid-tag (`<th`) before closing | Buffers `<think>` opening prefixes and emits structured `thinking` blocks |
| Re-parsing the full response on every token (`O(N²)`) breaks UI memoization | Incremental tail cursor freezes completed blocks with stable IDs and object references (`frozenCount`) |
| Inline formatting diverges between Web, iOS, Android, and Flutter | Opt-in zero-dep [`parseInlineMarkdown()`](./packages/core/src/inline.ts) produces a shared `InlineNode[]` AST (including nested `**bold *ital***`) |

---

## Quickstart

**Requirements:** Node.js `>= 22.0.0` (zero runtime dependencies).

```bash
git clone https://github.com/shtompa/streamkit.git
cd streamkit
npm test
npm run bench
```

### Streaming Usage (`@streamkit/core`)

```ts
import { createStreamParser } from "@streamkit/core";

const parser = createStreamParser({ parseInlines: true });

for await (const chunk of tokenStream) {
  const { blocks, frozenCount, isComplete } = parser.push(chunk);

  // blocks[0 .. frozenCount - 1] are permanently frozen with stable object references.
  // Memoized UI components (React.memo, Compose @Immutable, SwiftUI Equatable) skip re-rendering them.
}

const finalSnapshot = parser.finish(); // Marks all blocks complete and sets frozenCount = blocks.length
parser.reset();                        // Clears state for the next message
```

### Direct Utilities

```ts
import { healInlineMarkdown, parseInlineMarkdown } from "@streamkit/core";

// LIFO delimiter healing (intraword-safe underscores & currency-safe math)
healInlineMarkdown("Mix *italic **bold");          // "Mix *italic **bold***"
healInlineMarkdown("Keep foo_bar_baz and _ital");  // "Keep foo_bar_baz and _ital_"
healInlineMarkdown("Use ``a `b");                  // "Use ``a `b``"
healInlineMarkdown("Visit [Docs](https://ex");     // "Visit Docs"
healInlineMarkdown("Preview ![img](https://ex");   // "Preview "
healInlineMarkdown("Cost $100 and $x + y");        // "Cost $100 and $x + y$"

// Lightweight inline AST (zero dependencies)
parseInlineMarkdown("**bold *ital*** and `x` and $e^x$");
// [
//   {
//     type: "strong",
//     children: [
//       { type: "text", value: "bold " },
//       { type: "emphasis", children: [{ type: "text", value: "ital" }] }
//     ]
//   },
//   { type: "text", value: " and " },
//   { type: "code", value: "x" },
//   { type: "text", value: " and " },
//   { type: "math", tex: "e^x" }
// ]
```

---

## Verification Proof & Benchmark

### Test Suite (`npm test`)

All 21 cross-language golden fixtures and 8 core unit tests pass directly via Node's built-in test runner:

```text
> streamkit@0.1.0 test
> node --test packages/core/test/*.test.ts

✔ golden fixture: basic_heading_and_paragraph
✔ golden fixture: unclosed_code_fence_streaming
✔ golden fixture: four_backtick_fence_hides_partial_close
✔ golden fixture: closed_code_fence_followed_by_text
✔ golden fixture: thinking_block_streaming
✔ golden fixture: thinking_mid_tag_prefix_buffered
✔ golden fixture: partial_link_healing
✔ golden fixture: partial_image_stripped_while_streaming
✔ golden fixture: nested_emphasis_lifo_healing
✔ golden fixture: unordered_list_streaming
✔ golden fixture: partial_table_streaming
✔ golden fixture: partial_table_separator_no_flash
✔ golden fixture: display_math_streaming
✔ golden fixture: display_math_single_line
✔ golden fixture: paragraph_terminated_by_thematic_break
✔ golden fixture: inline_math_vs_currency
✔ golden fixture: table_survives_single_trailing_newline
✔ golden fixture: table_code_pipe_and_escaped_pipe
✔ golden fixture: list_with_indented_continuation
✔ golden fixture: task_list_streaming
✔ golden fixture: underscore_emphasis_intraword_safe
✔ healInlineMarkdown closes dangling inline markers with LIFO stack
✔ parseInlineMarkdown handles nested strong/emphasis and underscores
✔ single trailing newline does not prematurely freeze multi-line blocks
✔ parseInlineMarkdown produces lightweight cross-platform AST
✔ parseInlines option attaches inline AST to text-bearing blocks
✔ incremental freezing preserves object references and IDs across pushes
✔ handles CRLF split across chunk boundaries
✔ finish marks all blocks complete and reset clears state
ℹ tests 29
ℹ pass 29
ℹ fail 0
```

### Streaming Benchmark (`npm run bench`)

Measured locally on Node v26.13.1 streaming **13,439 characters** in **4-character chunks** (headings, bold/italic, code fences, task lists with continuations, aligned tables with code pipes, and inline math vs currency):

```text
StreamKit Core Benchmark
  Input size:    13,439 chars
  Chunks pushed: 3,360
  Blocks parsed: 220
  Frozen blocks: 220
  Total time:    6.64 ms
  Avg per chunk: 1.98 µs
```

See [`scripts/bench.ts`](./scripts/bench.ts) and the reference-stability test in [`packages/core/test/parser.test.ts`](./packages/core/test/parser.test.ts) confirming `s2.blocks[0] === s1.blocks[0]` and `frozenCount` progression across pushes.

---

## API & Specification Reference

### `StreamSnapshot`

```ts
type StreamSnapshot = {
  blocks: StreamBlock[];
  raw: string;
  isComplete: boolean;
  frozenCount: number; // Leading immutable blocks (isComplete: true)
};
```

### Block Types

Defined in [`spec/schema.md`](./spec/schema.md) and [`packages/core/src/types.ts`](./packages/core/src/types.ts):

- `heading` — `{ id, type: "heading", level: 1..6, text, inlines?, isComplete }`
- `paragraph` — `{ id, type: "paragraph", text, inlines?, isComplete }`
- `code` — `{ id, type: "code", language, code, isComplete }`
- `math` — `{ id, type: "math", tex, display: true, isComplete }`
- `list` — `{ id, type: "list", ordered, items, checked?, itemInlines?, isComplete }`
- `blockquote` — `{ id, type: "blockquote", text, inlines?, isComplete }`
- `table` — `{ id, type: "table", headers, rows, align?, headerInlines?, rowInlines?, isComplete }`
- `thinking` — `{ id, type: "thinking", text, isComplete }`
- `thematic_break` — `{ id, type: "thematic_break", isComplete: true }`

### Repository Structure

```text
streamkit/
├── spec/
│   └── schema.md                 # Canonical v0.2.0 AST, freezing & healing contract
├── fixtures/
│   └── streaming-cases.json      # 21 cross-language golden streaming test vectors
├── scripts/
│   └── bench.ts                  # Token-chunked streaming performance benchmark
├── docs/
│   └── PLAN.md                   # Multi-platform roadmap & architecture decisions
├── packages/
│   └── core/                     # @streamkit/core (zero dependencies)
│       ├── package.json
│       ├── tsconfig.json         # Strict TS config for dist/ (.js + .d.ts) builds
│       ├── src/
│       │   ├── index.ts          # Public exports
│       │   ├── types.ts          # StreamBlock, InlineNode, TableAlign, StreamSnapshot
│       │   ├── heal.ts           # LIFO stack-based inline Markdown healer
│       │   ├── inline.ts         # Lightweight InlineNode[] parser
│       │   └── parser.ts         # Incremental tail-cursor block-freezing parser
│       └── test/
│           └── parser.test.ts    # Golden fixture runner & regression tests
├── LICENSE                       # MIT
└── package.json                  # Workspace root
```

---

## Roadmap

| Phase | Deliverables | Status |
|---|---|---|
| **Phase 0** | Shared spec (`v0.2.0 Draft`) & golden fixture suite | Done |
| **Phase 1** | `@streamkit/core` incremental parser, LIFO healer, `InlineNode[]`, table `align`, task lists, benchmark | Done |
| **Phase 1** | `@streamkit/adapters` (OpenAI, Anthropic, Gemini, Ollama, SSE) & `@streamkit/react` | Planned |
| **Phase 2** | `@streamkit/react-native` & `streamkit-compose` (Kotlin Multiplatform) | Planned |
| **Phase 3** | `streamkit_flutter` (Dart) & `StreamKitSwiftUI` (Swift Package Manager) | Planned |
| **Phase 4** | Docs site, optional plugin registry | Planned |

Full details in [`docs/PLAN.md`](./docs/PLAN.md).

## License

[MIT](./LICENSE)
