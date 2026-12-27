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

### Stream Adapters (`@streamkit/adapters`)

Zero-dependency `ReadableStream` / SSE / NDJSON adapters for major LLM APIs:

```ts
import { fromOpenAI, fromAnthropic, fromGemini, fromOllama } from "@streamkit/adapters";
import { createStreamParser } from "@streamkit/core";

const response = await fetch("/api/chat", { method: "POST" });
const parser = createStreamParser({ parseInlines: true });

// Swap with fromAnthropic(response), fromGemini(response), or fromOllama(response)
for await (const chunk of fromOpenAI(response)) {
  const { blocks, frozenCount } = parser.push(chunk);
}
const finalSnapshot = parser.finish();
```

`fromAnthropic()` wraps `thinking_delta` events in `<think>...</think>` automatically (disable with `{ includeThinking: false }`).

### Headless React Hooks (`@streamkit/react`)

```tsx
import { fromOpenAI } from "@streamkit/adapters";
import {
  useStreamMarkdown,
  useSmartScroll,
  useCopyCode,
  useThinkingBlock,
} from "@streamkit/react";

const stream = useStreamMarkdown(fromOpenAI(response), { parseInlines: true });
const scroll = useSmartScroll<HTMLDivElement>(stream.raw, { threshold: 48 });
const copy = useCopyCode();
const thinking = useThinkingBlock(false);
```

- `stream.frozen` holds immutable completed blocks; `stream.active` holds the trailing block(s).
- Pure state controllers (`createSmartScrollController`, `createThinkingController`, `splitSnapshotBlocks`) are also exported from `@streamkit/react/controllers` with zero React dependency.

---

## Verification Proof & Benchmark

### Test Suite (`npm test`)

All 40 tests across `@streamkit/core`, `@streamkit/adapters`, and `@streamkit/react` pass via Node's built-in test runner:

```text
> streamkit@0.2.0 test
> node --test packages/core/test/*.test.ts packages/adapters/test/*.test.ts packages/react/test/*.test.ts

ℹ tests 40
ℹ pass 40
ℹ fail 0
ℹ duration_ms 101.99
```

- **`@streamkit/core`:** 21 golden fixtures + 8 unit/regression tests
- **`@streamkit/adapters`:** 7 tests (SSE chunk splits, OpenAI Chat & Responses API, Anthropic text + thinking, Gemini, Ollama NDJSON)
- **`@streamkit/react`:** 4 tests (smart scroll pinning/yielding, thinking duration controller, frozen/active slice splitting)
- **`@streamkit/react-native`:** 3 tests (event normalization, smart scroll controller, key extractor)
- **`packages/swift` (`StreamKit`):** **21/21 golden fixtures + inline/freezing checks** verified directly via `swiftc` (full `swift test` requires Xcode/`XCTest`).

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
│   ├── core/                     # @streamkit/core (zero dependencies)
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── src/                  # index, types, heal, inline, parser
│   │   └── test/parser.test.ts
│   ├── adapters/                 # @streamkit/adapters (zero dependencies)
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── src/                  # index, sse, providers (OpenAI, Anthropic, Gemini, Ollama)
│   │   └── test/adapters.test.ts
│   ├── react/                    # @streamkit/react (headless hooks + pure controllers)
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── src/                  # index, controllers, hooks
│   │   └── test/controllers.test.ts
│   ├── react-native/             # @streamkit/react-native (reuses @streamkit/core + FlatList helpers)
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── src/                  # index, scroll, hooks
│   │   └── test/scroll.test.ts
│   ├── compose/                  # streamkit-compose (Kotlin Multiplatform zero-dep port)
│   │   ├── build.gradle.kts
│   │   └── src/
│   │       ├── commonMain/kotlin/dev/streamkit/  # Types, Heal, Inline, StreamParser
│   │       └── commonTest/kotlin/dev/streamkit/  # StreamParserTest
│   ├── flutter/                  # streamkit_flutter (Dart/Flutter zero-dep port)
│   │   ├── pubspec.yaml
│   │   ├── lib/                  # streamkit_flutter.dart + src/{types,heal,inline,parser}.dart
│   │   └── test/parser_test.dart
│   └── swift/                    # StreamKit (Swift Package Manager zero-dep port)
│       ├── Package.swift
│       ├── Sources/StreamKit/    # Types, Heal, Inline, StreamParser
│       └── Tests/StreamKitTests/ # StreamKitTests (golden fixture runner)
├── LICENSE                       # MIT
└── package.json                  # Workspace root
```

---

## Roadmap

| Phase | Deliverables | Status |
|---|---|---|
| **Phase 0** | Shared spec (`v0.2.0`) & golden fixture suite | Done |
| **Phase 1** | `@streamkit/core`, `@streamkit/adapters`, `@streamkit/react`, benchmark | Done |
| **Phase 2** | `@streamkit/react-native` & `streamkit-compose` (Kotlin Multiplatform) | Done |
| **Phase 3** | `streamkit_flutter` (Dart) & `StreamKitSwiftUI` (Swift Package Manager) | Done |
| **Phase 4** | Docs site, optional plugin registry | Planned |

Full details in [`docs/PLAN.md`](./docs/PLAN.md).

## License

[MIT](./LICENSE)

## Trademarks

All product and platform names referenced for interoperability (including OpenAI, Anthropic, Google Gemini, Ollama, React, React Native, Kotlin, Compose, Flutter, Dart, Swift, and SwiftUI) are trademarks of their respective owners. StreamKit is an independent open-source project and is not affiliated with or endorsed by any of these organizations.
