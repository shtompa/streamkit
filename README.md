# StreamKit

**Make AI chat responses look smooth and unbroken while they are still typing.**

When an AI model streams an answer word by word, normal Markdown parsers break: bold text flashes raw `**` stars, links show half-typed URLs, code blocks spill across the screen, tables jump around, and long replies slow down your app because the entire message gets re-read on every new word.

**StreamKit** is a lightweight, **zero-dependency** toolkit that fixes all of those problems using one shared specification (`spec/schema.md`) and native implementations for **Web (TypeScript/React), React Native, Kotlin/Compose (KMP), Dart/Flutter, and Swift/SwiftUI**.

---

## How StreamKit Helps (Plain English + Technical Terms)

| What users notice | What's happening under the hood | How StreamKit fixes it |
|---|---|---|
| Raw `**bold`, `*italic`, `__bold`, `_italic`, `~~strike`, or `` `code `` symbols flicker while typing | **Incomplete inline delimiters** arrive before their closing pair | **LIFO stack-based healing** (`healInlineMarkdown`) temporarily closes open markers in reverse nesting order (and ignores snake_case like `foo_bar_baz`) |
| Half-typed links like `[Docs](https://ex` or images like `![chart](https://ex` look broken | **Partial link/image syntax** is missing its closing `)` | Strips incomplete link URLs down to plain `Docs` and hides incomplete images until `)` arrives |
| Code blocks spill outside their box or show stray backticks | **Split or multi-backtick code fences** (` ``` ` or `` ```` ``) arrive mid-fence | Tracks exact opening fence length (`N >= 3`) and hides partial closing backticks (`1..N-1`) while streaming |
| Tables briefly appear as messy `\| Name \| Role \|` text before snapping into a grid | **Partial separator rows** (`\| --`) aren't recognized by standard parsers | Emits a structured `table` block immediately, ignores `\|` inside inline code, unescapes `\\|`, and exposes column `align` (`left` / `center` / `right`) |
| A table, list, or paragraph suddenly splits in two mid-stream | **Single trailing newline (`\n`) chunking** tricks line-based parsers into ending the block | Keeps multi-line blocks open until a blank line (`\n\n`), a different block opener, or `finish()` |
| Dollar prices like `$100` turn into weird math fonts | **Ambiguous `$` delimiters** confuse math parsers | Uses a **currency-safe heuristic** so `$100` and `$5.99` stay text while `$x + y$` and `$$...$$` parse as math |
| Reasoning tags like `<think>` flash raw `<th` text | **Mid-tag streaming prefixes** leak before the tag finishes | Buffers `<think>` opening prefixes and emits structured `thinking` blocks |
| Long AI answers lag and stutter on phones and laptops | **Full-document re-parsing (`O(N²)`)** re-renders every finished paragraph on every token | **Incremental tail-cursor block freezing** (`frozenCount`) keeps finished blocks at identical object references so memoized UIs (`React.memo`, Compose `@Immutable`, SwiftUI `Equatable`) skip re-rendering them |
| Bold, links, and code look different on Web vs iOS vs Android | Each platform uses a different Markdown library | Optional **zero-dep inline AST** (`parseInlineMarkdown()` → `InlineNode[]`) gives every platform the exact same tree to render |

---

## How It Works (3-Step Pipeline)

```text
LLM API stream (SSE / NDJSON)
        │
        ▼
  @streamkit/adapters       ── Turns OpenAI, Anthropic, Gemini, or Ollama streams into plain text chunks
        │
        ▼
  @streamkit/core           ── Incremental block-freezing parser + LIFO syntax healer + optional InlineNode[] AST
        │                      (Equivalent zero-dep ports exist in Kotlin, Dart, and Swift)
        ▼
  Your UI layer             ── Renders frozen completed blocks (cached) + only the active trailing block
```

---

## Install & Import

StreamKit is zero-dependency on every platform. Today, packages are ready to consume directly from GitHub (`v0.5.0`) or publish to your own registry via `maven-publish` (not yet published to npm, pub.dev, or Maven Central).

### Kotlin / Android / Compose Multiplatform (`com.shtompa.streamkit`)

Published automatically to **GitHub Packages** on every `v*` release tag (`packages/compose/build.gradle.kts`). Because GitHub Packages requires authentication even for public repositories, supply a GitHub username and personal access token (`read:packages` scope):

```kotlin
// settings.gradle.kts
dependencyResolutionManagement {
    repositories {
        maven {
            name = "GitHubPackages"
            url = uri("https://maven.pkg.github.com/shtompa/streamkit")
            credentials {
                username = providers.gradleProperty("gpr.user").orNull ?: System.getenv("GITHUB_ACTOR")
                password = providers.gradleProperty("gpr.key").orNull ?: System.getenv("GITHUB_TOKEN")
            }
        }
        mavenCentral()
    }
}

// build.gradle.kts
dependencies {
    implementation("com.shtompa.streamkit:streamkit:0.7.0")
}
```

Or publish locally from the repo in one command:

```bash
cd packages/compose && gradle publishToMavenLocal
```

```kotlin
import com.shtompa.streamkit.StreamParser
import com.shtompa.streamkit.StreamParserOptions
import com.shtompa.streamkit.healInlineMarkdown
import com.shtompa.streamkit.parseInlineMarkdown

val parser = StreamParser(StreamParserOptions(parseInlines = true))
val snapshot = parser.push("# Hello\n\nStreaming **bold")
```

### Dart / Flutter (`streamkit_flutter`)

```yaml
# pubspec.yaml
dependencies:
  streamkit_flutter:
    git:
      url: https://github.com/shtompa/streamkit.git
      path: packages/flutter
      ref: v0.5.0
```

```dart
import 'package:streamkit_flutter/streamkit_flutter.dart';

final parser = StreamParser(const StreamParserOptions(parseInlines: true));
final snapshot = parser.push('# Hello\n\nStreaming **bold');
```

### Swift / SwiftUI (`StreamKit` — Swift Package Manager)

```swift
// Package.swift
dependencies: [
    .package(url: "https://github.com/shtompa/streamkit.git", from: "0.5.0")
]
```

*(Note: `Package.swift` lives in `packages/swift/` in this monorepo, so in Xcode/SPM you can also add it as a local package referencing `packages/swift`.)*

```swift
import StreamKit

let parser = StreamParser(options: .init(parseInlines: true))
let snapshot = parser.push("# Hello\n\nStreaming **bold")
```

### TypeScript / React / React Native

Clone or add the repo as a workspace dependency (`packages/core`, `packages/adapters`, `packages/react`, `packages/react-native`):

```bash
git clone https://github.com/shtompa/streamkit.git
cd streamkit
npm test
npm run bench
```

---

## Quickstart

**Requirements:** Node.js `>= 22.0.0` (zero runtime dependencies).

```bash
git clone https://github.com/shtompa/streamkit.git
cd streamkit
npm test
npm run bench
```

### 1. Basic Streaming (`@streamkit/core`)

Feed each incoming chunk into `push(chunk)`. StreamKit returns the current list of blocks plus `frozenCount` telling your UI which leading blocks are finished forever and safe to cache:

```ts
import { createStreamParser } from "@streamkit/core";

const parser = createStreamParser({ parseInlines: true });

for await (const chunk of tokenStream) {
  const { blocks, frozenCount, isComplete } = parser.push(chunk);

  // blocks[0 .. frozenCount - 1] are permanently frozen (same object reference every push).
  // Only blocks[frozenCount ..] are still changing.
}

const finalSnapshot = parser.finish(); // Marks every block complete and frozen
parser.reset();                        // Clears state for the next chat message
```

### 2. Connect Directly to AI APIs (`@streamkit/adapters`)

Skip writing custom **SSE (Server-Sent Events)** or **NDJSON** line parsers:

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

`fromAnthropic()` wraps `thinking_delta` events inside `<think>...</think>` automatically (disable with `{ includeThinking: false }`).

### 3. Headless React Hooks (`@streamkit/react`)

Use ready-made state hooks without locking into any UI or CSS library:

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

- **`useStreamMarkdown`** separates `stream.frozen` (never changes again) from `stream.active` (currently typing).
- **`useSmartScroll`** follows new tokens automatically, stops the instant the user scrolls up to read, and resumes when they scroll back to the bottom.
- **`useCopyCode`** manages clipboard copying and temporary "Copied!" state.
- **`useThinkingBlock`** tracks collapse/expand state and elapsed reasoning time (`elapsedMs`).
- Pure, zero-React state controllers are also exported from `@streamkit/react/controllers`.

### 4. Direct Helper Functions

You can also call the healer or inline AST parser directly on any string:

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
```

---

## Verification Proof & Benchmark

### Cross-Platform Test Suite

- **TypeScript / Node (`npm test`):** **43/43 tests passed** (`core`: 21 golden fixtures + 8 unit/regression tests, `adapters`: 7 tests, `react`: 4 tests, `react-native`: 3 tests).
- **Kotlin Multiplatform (`packages/compose`):** **Passed** in GitHub Actions CI (`gradle jvmTest`).
- **Dart / Flutter (`packages/flutter`):** **Passed** in GitHub Actions CI (`dart test`).
- **Swift (`packages/swift`):** **21/21 golden fixtures + inline/freezing checks passed** via `swiftc`.

### Streaming Benchmark (`npm run bench`)

Measured locally on Node v26.13.1 streaming **13,439 characters** in **4-character chunks** (headings, bold/italic, code fences, task lists with continuations, aligned tables with code pipes, and inline math vs currency):

```text
StreamKit Core Benchmark
  Input size:    13,439 chars
  Chunks pushed: 3,360
  Blocks parsed: 220
  Frozen blocks: 220
  Total time:    7.77 ms
  Avg per chunk: 2.31 µs
```

See [`scripts/bench.ts`](./scripts/bench.ts) and [`packages/core/test/parser.test.ts`](./packages/core/test/parser.test.ts).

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
├── packages/
│   ├── core/                     # @streamkit/core (zero dependencies)
│   ├── adapters/                 # @streamkit/adapters (OpenAI, Anthropic, Gemini, Ollama, SSE)
│   ├── react/                    # @streamkit/react (headless hooks + pure controllers)
│   ├── react-native/             # @streamkit/react-native (reuses @streamkit/core + FlatList helpers)
│   ├── compose/                  # streamkit-compose (Kotlin Multiplatform zero-dep port)
│   ├── flutter/                  # streamkit_flutter (Dart/Flutter zero-dep port)
│   └── swift/                    # StreamKit (Swift Package Manager zero-dep port)
├── LICENSE                       # MIT
└── package.json                  # Workspace root
```

---

## License

[MIT](./LICENSE)

## Trademarks

All product and platform names referenced for interoperability (including OpenAI, Anthropic, Google Gemini, Ollama, React, React Native, Kotlin, Compose, Flutter, Dart, Swift, and SwiftUI) are trademarks of their respective owners. StreamKit is an independent open-source project and is not affiliated with or endorsed by any of these organizations.
