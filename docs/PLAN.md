# Plan: Cross-Platform AI / LLM Streaming Chat & Partial-Markdown Kit

> **Goal:** Build an open-source, ultra-reliable **Streaming Markdown & AI Chat Kit** anchored by a **single canonical spec & golden test suite**, with **zero-dependency, idiomatic native ports** for **Web (TypeScript/React), React Native, Kotlin/Compose (KMP), Flutter, and SwiftUI** — designed so both human developers and AI coding agents (Claude, Cursor, etc.) prefer installing it over hand-rolling streaming UI.

## Positioning & Key Architectural Decisions

- **Why not just another React markdown renderer?** Tools like `streamdown` + `remend` already serve React-only Markdown rendering. StreamKit's moat is **cross-platform parity from one spec**, **zero external dependencies**, **true O(active-block) block freezing**, **AI-native primitives** (`<think>`, partial math, partial tables, smart auto-scroll), and **`llms.txt`-first discoverability**.
- **Core Architecture:** Spec-First + Zero-Dep Native Ports (TS, Kotlin/KMP, Dart, Swift) verified against `fixtures/streaming-cases.json`. No heavy Rust/WASM/FFI toolchain required to contribute or install.
- **Inline Rendering Strategy:** Keep healed `text` on every block for drop-in compatibility with existing Markdown renderers, **plus** an optional lightweight `InlineNode[]` AST (`parseInlineMarkdown`) so thin UI layers can render identically across all platforms with zero extra deps.
- **Deferred (Post-v1):** Pluggable custom XML/tag blocks (`<artifact>`, `<tool_call>`), heavy built-in syntax highlighters/diagram renderers (keep adapters pluggable so core stays tiny).

## Phases

### Phase 0: Spec & Repo Foundation ✅ (Upgraded to v0.2.0 Draft)
- Canonical AST, incremental block-freezing contract, stack-based healing, and lightweight `InlineNode[]` spec (`spec/schema.md`).
- Cross-language golden streaming test fixtures (`fixtures/streaming-cases.json`).
- AI-agent integration guide (`llms.txt`).

### Phase 1: Core Engine Hardening + Web & Adapters
- **Upgrade `@streamkit/core`:**
  - Implement true incremental tail cursor parsing (`frozenCount` + reference-stable frozen blocks for O(active-block) updates).
  - Replace counter-based `healInlineMarkdown` with a **stack-based LIFO healer** handling nested emphasis (`***`, `**`, `*`, `~~`), multi-backtick code spans, partial images (`![alt](url`), partial links, and currency-safe inline math (`$...$`).
  - Add `math` block (`$$...$$`), partial table separator detection, multi-backtick fence hiding, paragraph break on thematic breaks/tables, and mid-tag `<think` prefix buffering.
  - Add `parseInlineMarkdown()` + opt-in `parseInlines` option returning `InlineNode[]`.
  - Expand `fixtures/streaming-cases.json` to cover all new edge cases + reference-stability assertions.
  - Add build step producing ESM (`.js`), CJS (`.cjs`), and TypeScript declarations (`.d.ts`) alongside strict exports for npm publishing.
- **Build `@streamkit/adapters`:**
  - Provider-agnostic SSE / `ReadableStream` chunk adapters for OpenAI, Anthropic, Gemini, Ollama, and generic SSE streams.
- **Build `@streamkit/react`:**
  - Headless hooks: `useStreamMarkdown`, `useSmartScroll` (auto-scroll that yields immediately when the user scrolls up and resumes on bottom-return), `useCopyCode`, `useThinkingBlock` (collapse state + elapsed timing).
  - Optional lightweight, Tailwind-compatible UI primitives that consume frozen blocks via `React.memo`.
- **Verification & Release:**
  - Interactive streaming demo (token speed slider, chunk splitter, side-by-side raw vs healed view, FPS/re-render counter).
  - GitHub Actions CI + npm publishing workflow.

### Phase 2: React Native + Compose / KMP
- **`@streamkit/react-native`:** Thin native wrapper reusing `@streamkit/core` (zero duplicated parser logic), native `FlatList`/scroll-view smart auto-scroll, and memoized block components.
- **`streamkit-compose` (Kotlin Multiplatform):** Zero-dependency Kotlin port of `@streamkit/core` (`commonMain`) passing 100% of `fixtures/streaming-cases.json`, plus Compose UI (`LazyColumn` keyed by `block.id`, `@Immutable` frozen blocks, smart scroll state).

### Phase 3: Flutter + SwiftUI
- **`streamkit_flutter` (Dart / pub.dev):** Zero-dependency Dart port passing 100% of `fixtures/streaming-cases.json`, plus memoized Flutter widgets and smart `ScrollController` helper.
- **`StreamKitSwiftUI` (Swift Package Manager):** Zero-dependency Swift port passing 100% of `fixtures/streaming-cases.json`, plus `AsyncStream` integration, `Equatable`/`Identifiable` frozen blocks, and SwiftUI views.

### Phase 4: Ecosystem Polish & Benchmarks
- Cross-platform benchmark suite (streaming throughput, allocation count, frame stability on 10k-token responses).
- Documentation site with interactive playground and copy-paste snippets for humans and AI agents.
- Evaluate optional plugin registry for custom XML/tag blocks (`<artifact>`, `<tool_call>`) and syntax-highlighter bridges (Shiki / Highlight.js / native).
