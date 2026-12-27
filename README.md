# StreamKit

A **cross-platform AI / LLM Streaming Chat & Partial-Markdown Kit** designed with one shared spec and golden test suite across **Web (TypeScript/React), React Native, Flutter, Jetpack Compose, and SwiftUI**.

Built so both developers and AI coding agents (Claude, Cursor, etc.) can drop it in instead of hand-rolling fragile streaming Markdown parsers, flickering code blocks, and broken auto-scroll.

## Status

- **Phase 0 (Done):** Monorepo structure, shared AST/event spec, golden streaming test fixtures, and `llms.txt`.
- **Phase 1 (In Progress):** `@streamkit/core` zero-dependency TypeScript streaming partial-markdown engine.
- **Planned:** `@streamkit/react`, `@streamkit/react-native`, `streamkit-compose`, `streamkit_flutter`, `StreamKitSwiftUI`.

## Repository Layout

```text
streamkit/
├── spec/                  # Shared AST, streaming event & healing specification
├── fixtures/              # Cross-language golden streaming test vectors (JSON)
├── docs/
│   └── PLAN.md            # Full roadmap, architecture & publishing strategy
├── packages/
│   └── core/              # Zero-dependency TypeScript streaming parser (@streamkit/core)
├── llms.txt               # Concise AI-agent integration guide
├── LICENSE                # MIT
└── package.json           # Workspace root
```

## Quickstart

```bash
npm test
```

See [llms.txt](./llms.txt) for AI-agent copy-paste usage and [docs/PLAN.md](./docs/PLAN.md) for the roadmap.

## License

MIT
