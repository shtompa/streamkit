# StreamKit Shared Specification (v0.2.0)

Every platform implementation (`@streamkit/core`, Kotlin/KMP Compose, Dart/Flutter, Swift/SwiftUI) MUST conform to this AST, incremental freezing contract, and healing rules, and MUST pass `fixtures/streaming-cases.json`.

## 1. Stream Output Shape & Incremental Freezing

Each `push(chunk)` and `finish()` call returns:

```ts
interface StreamSnapshot {
  blocks: StreamBlock[];
  raw: string;
  isComplete: boolean;
  frozenCount: number; // Number of leading blocks guaranteed immutable (isComplete: true)
}
```

### Freezing & Structural Sharing Guarantees
- Every block has a stable `id` (e.g., `block-0`, `block-1`) that MUST NOT change across subsequent `push()` calls.
- `isComplete: true` on a block means it is **frozen** and will never mutate again.
- Only the trailing active block (and any nested open container such as an unclosed code fence, math block, or `<think>` block) may have `isComplete: false` while streaming.
- **Reference stability:** Implementations MUST maintain a cursor pointing to the start of the active tail so `push(chunk)` parses **only** the unfrozen tail (`O(active-block)` work per push, avoiding `O(N²)` full-document re-parses). Frozen block objects MUST retain identical object references across snapshots so React (`memo`), Compose (`@Immutable`), Flutter, and SwiftUI skip re-rendering them.
- `finish()` closes all open blocks, marks `isComplete: true` on every block and the snapshot, and sets `frozenCount = blocks.length`.
- `reset()` clears all internal state back to an empty snapshot (`blocks: []`, `raw: ""`, `isComplete: false`, `frozenCount: 0`).

### Parser Options (Minimal Core Surface)
```ts
interface StreamParserOptions {
  /** Parse lightweight inline AST nodes (`inlines`) onto text-bearing blocks. Default: false. */
  parseInlines?: boolean;
}
```

## 2. Block Types

Every block includes `id: string` and `isComplete: boolean`.

- `heading`: `{ id, type: "heading", level: 1..6, text: string, inlines?: InlineNode[], isComplete: boolean }`
- `paragraph`: `{ id, type: "paragraph", text: string, inlines?: InlineNode[], isComplete: boolean }`
- `code`: `{ id, type: "code", language: string, code: string, isComplete: boolean }`
- `math`: `{ id, type: "math", tex: string, display: true, isComplete: boolean }`
- `list`: `{ id, type: "list", ordered: boolean, items: string[], checked?: (boolean | null)[], itemInlines?: InlineNode[][], isComplete: boolean }`
- `blockquote`: `{ id, type: "blockquote", text: string, inlines?: InlineNode[], isComplete: boolean }`
- `table`: `{ id, type: "table", headers: string[], rows: string[][], align?: ("left" | "center" | "right" | null)[], headerInlines?: InlineNode[][], rowInlines?: InlineNode[][][], isComplete: boolean }`
- `thinking`: `{ id, type: "thinking", text: string, isComplete: boolean }`
- `thematic_break`: `{ id, type: "thematic_break", isComplete: true }`

### Block-Level Parsing Edge Cases
- **Single trailing newline:** Multi-line blocks (`paragraph`, `list`, `blockquote`, `table`) MUST NOT freeze solely because the buffer ends with a single trailing `\n`. They remain `isComplete: false` until a blank line (`\n\n`), a different block opener, or `finish()`.
- **Multi-backtick fences:** A code fence opened with `N >= 3` backticks (e.g., `` ```` ``) is closed only by a line with at least `N` backticks and no trailing non-whitespace characters. While streaming (`!streamFinished`), a partial closing fence on the very last line matching `^`{1,N-1}$` MUST be hidden without prematurely finalizing the block.
- **Display math (`$$...$$`):** Once a line starting with `$$` is encountered, subsequent lines belong to the `math` block until a closing `$$` line or `finish()`. Single-line `$$expr$$` is emitted immediately as a complete `math` block.
- **Partial table detection & code-safe pipes:** When a candidate header row containing `|` is immediately followed on the next streaming line by a partial separator prefix (e.g., `| --` or `| :---:`), emit a `table` block with `rows: []` and `isComplete: false` instead of flashing raw pipe text as a paragraph. Row splitting ignores `|` inside inline backtick spans and unescapes `\|`. Column alignments (`:---`, `:---:`, `---:`) are exposed in `align`.
- **Task lists & continuations:** Unordered items starting with `[x] ` / `[X] ` / `[ ] ` populate `checked` (`true` / `false` / `null` for non-task items in mixed lists) and strip the checkbox marker from `items`. Indented non-list lines (`>= 2` spaces or `\t`) continue the preceding list item.
- **Paragraph termination:** A paragraph stops before blank lines, code fences, display math (`$$`), `<think>` tags, headings, blockquotes, list items, thematic breaks (`---`, `***`, `___`), and table header+separator pairs.
- **Mid-tag `<think>` buffering:** If the very last streaming line ends with an incomplete opening tag prefix of `<think>` (e.g., `<th`, `<thin`), hide that trailing prefix until the next chunk disambiguates whether it is a thinking block or literal text.
- **CRLFs:** Normalize `\r\n` to `\n` before parsing.

## 3. Inline Healing Rules (`healInlineMarkdown`)

When rendering text inside an active block (`isComplete: false`), implementations MUST apply `healInlineMarkdown(text)` using a **stack-based scanner** (not independent counters):

1. **Incomplete trailing image (`![alt](url`):** If an unclosed `![alt](...` appears at the tail without a closing `)`, strip the incomplete image syntax so broken image placeholders never flicker while streaming.
2. **Incomplete trailing link (`[label](url`):** If an unclosed `[label](...` appears at the tail without a closing `)`, strip the incomplete `(url` suffix and render `label` until `)` arrives.
3. **Incomplete trailing link label (`[label`):** If an unclosed `[label` (no `]` yet) is at the tail outside inline code, keep literal text as-is (do not invent a URL) and avoid flickering brackets.
4. **Multi-backtick inline code spans (`` ` `` / `` `` ``):** Match opening and closing backtick runs of equal length. If an inline code span is unclosed at the end of the text, append the matching number of backticks. Do NOT heal emphasis markers inside inline code spans.
5. **LIFO emphasis stack (`***`, `**`, `*`, `__`, `_`, `~~`):** Track open inline delimiters on a stack outside inline code spans:
   - `***` pushes/pops bold+italic cleanly.
   - `**` / `__` toggles bold (`__` and `_` are intraword-safe so `foo_bar_baz` is never treated as emphasis).
   - `*` / `_` toggles italic.
   - `~~` toggles strikethrough.
   - At the end of the string, close remaining unclosed delimiters in **LIFO (reverse)** order so `*italic **bold` heals as `*italic **bold***` and `**bold *italic` heals as `**bold *italic***`.
6. **Inline math (`$...$`):** Only treat `$` as a math opener when not escaped (`\$`), not followed immediately by whitespace or a digit-only currency pattern (e.g., `$100` or `$5.99` stays literal text), and outside inline code. If an inline math span is genuinely open at the tail, append a closing `$`.
7. **Escaped characters:** Backslash-escaped characters (`\*`, `` \` ``, `\$`, `\[`, `\~`) are ignored by the delimiter scanner.

## 4. Lightweight Inline AST (`InlineNode[]`)

To guarantee 100% cross-platform visual parity with **zero external dependencies**, implementations provide `parseInlineMarkdown(text: string): InlineNode[]` using the healed text:

```ts
type InlineNode =
  | { type: "text"; value: string }
  | { type: "strong"; children: InlineNode[] }
  | { type: "emphasis"; children: InlineNode[] }
  | { type: "strikethrough"; children: InlineNode[] }
  | { type: "code"; value: string }
  | { type: "math"; tex: string }
  | { type: "link"; label: string; url: string; children: InlineNode[] }
  | { type: "image"; alt: string; url: string };
```

- When `parseInlines: true` is passed to `createStreamParser`, every text-bearing block includes its parsed `inlines` array (or `itemInlines` / `headerInlines` / `rowInlines`).
- Consumers that already use their own Markdown renderer may leave `parseInlines: false` and render `block.text` directly.

## 5. Golden Test Suite Contract

`fixtures/streaming-cases.json` is the single source of truth for cross-language conformance. Test cases MUST cover:
- Basic heading + paragraph + inline healing
- Unclosed and closed code fences (including split backticks and 4-backtick fences)
- Thinking blocks (streaming, single-line, multi-line, mid-tag `<th` prefix)
- Partial and complete links and images
- Ordered and unordered lists
- Partial tables (including partial separator rows) and complete tables
- Display math (`$$...$$`) and inline math (`$...$`) vs currency (`$100`)
- Stack-based nested emphasis (`*a **b`, `**a *b`, `***ab`)
- Multi-backtick inline code spans
- Paragraph terminated by thematic break / table / fence
- Block freezing / reference-stability check (completed blocks do not mutate or change IDs across subsequent pushes)
