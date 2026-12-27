import { healInlineMarkdown } from "./heal.ts";
import { parseInlineMarkdown } from "./inline.ts";
import type {
  StreamBlock,
  StreamParser,
  StreamParserOptions,
  StreamSnapshot,
} from "./types.ts";

const THINK_OPEN = "<think>";
const THINK_CLOSE = "</think>";

function isThematicBreak(trimmed: string): boolean {
  return /^(?:---+|\*\*\*+|___+)$/.test(trimmed);
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("-")) return false;
  return /^\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?$/.test(trimmed);
}

function isPartialTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|") || !trimmed.includes("-")) return false;
  return /^\|(?:\s*:?-*:?\s*\|?)+$/.test(trimmed);
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function isListItem(line: string): { ordered: boolean; text: string } | null {
  const unordered = line.match(/^\s*[-*+]\s+(.*)$/);
  if (unordered) return { ordered: false, text: unordered[1] };

  const ordered = line.match(/^\s*\d+[.)]\s+(.*)$/);
  if (ordered) return { ordered: true, text: ordered[1] };

  return null;
}

function isThinkOpenPrefix(trimmed: string): boolean {
  return trimmed.length > 0 && trimmed.length < THINK_OPEN.length && THINK_OPEN.startsWith(trimmed);
}

function startsTable(lines: string[], index: number, streamFinished: boolean): boolean {
  const line = lines[index];
  if (!line.includes("|")) return false;
  if (index + 1 >= lines.length) return false;
  const next = lines[index + 1];
  if (isTableSeparator(next)) return true;
  if (!streamFinished && index + 1 === lines.length - 1 && isPartialTableSeparator(next)) {
    return true;
  }
  return false;
}

type ParseTailResult = {
  blocks: StreamBlock[];
  /** Number of leading blocks emitted from this tail that are permanently frozen. */
  newlyFrozenCount: number;
  /** Number of lines consumed by `newlyFrozenCount` blocks (relative to `lines`). */
  consumedLines: number;
};

function parseTail(
  lines: string[],
  startLine: number,
  idOffset: number,
  streamFinished: boolean,
  parseInlines: boolean,
): ParseTailResult {
  const blocks: StreamBlock[] = [];
  let newlyFrozenCount = 0;
  let consumedLines = startLine;
  let canStillFreeze = true;
  let i = startLine;

  const commitBlock = (block: StreamBlock, endLine: number): void => {
    blocks.push(block);
    // Freeze leading contiguous complete blocks while streaming (or all when finished).
    // Never advance the freeze cursor if a block is incomplete, or if it ended right on
    // the very last line of a still-open stream where the next chunk could extend it.
    if (canStillFreeze && block.isComplete && (streamFinished || endLine < lines.length)) {
      newlyFrozenCount++;
      consumedLines = endLine;
    } else {
      canStillFreeze = false;
    }
  };

  const nextId = () => `block-${idOffset + blocks.length}`;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed === "") {
      i++;
      if (canStillFreeze) {
        consumedLines = i;
      }
      continue;
    }

    // 0. Mid-tag `<think>` prefix buffering on the last streaming line
    const isLastLine = i === lines.length - 1;
    if (!streamFinished && isLastLine && isThinkOpenPrefix(trimmed)) {
      canStillFreeze = false;
      break;
    }

    // 1. Thinking block: <think> ... </think>
    if (trimmed.startsWith(THINK_OPEN)) {
      const firstLineRest = line.slice(line.indexOf(THINK_OPEN) + THINK_OPEN.length);
      const thinkLines: string[] = [];
      let closed = false;

      if (firstLineRest.includes(THINK_CLOSE)) {
        const endIdx = firstLineRest.indexOf(THINK_CLOSE);
        const body = firstLineRest.slice(0, endIdx).trim();
        if (body) thinkLines.push(body);
        closed = true;
        i++;
      } else {
        if (firstLineRest.trim()) thinkLines.push(firstLineRest.trimStart());
        i++;
        while (i < lines.length) {
          const cur = lines[i];
          const closeIdx = cur.indexOf(THINK_CLOSE);
          if (closeIdx !== -1) {
            const before = cur.slice(0, closeIdx).trimEnd();
            if (before) thinkLines.push(before);
            closed = true;
            i++;
            break;
          }
          thinkLines.push(cur);
          i++;
        }
      }

      commitBlock(
        {
          id: nextId(),
          type: "thinking",
          text: thinkLines.join("\n").trim(),
          isComplete: closed || streamFinished,
        },
        i,
      );
      continue;
    }

    // 2. Fenced code block: ```lang ... ``` (supports 3+ backticks)
    const fenceMatch = trimmed.match(/^(`{3,})(.*)$/);
    if (fenceMatch) {
      const fenceMarker = fenceMatch[1];
      const fenceLen = fenceMarker.length;
      const language = fenceMatch[2].trim();
      const codeLines: string[] = [];
      let closed = false;
      i++;

      while (i < lines.length) {
        const cur = lines[i];
        const curTrim = cur.trim();
        if (curTrim.length >= fenceLen && /^`+$/.test(curTrim)) {
          closed = true;
          i++;
          break;
        }
        // Hide partial closing fence (1..N-1 backticks) on the very last streaming line
        // without marking the code block complete.
        const atLastLine = i === lines.length - 1;
        if (
          !streamFinished &&
          atLastLine &&
          curTrim.length > 0 &&
          curTrim.length < fenceLen &&
          /^`+$/.test(curTrim)
        ) {
          i++;
          break;
        }
        codeLines.push(cur);
        i++;
      }

      commitBlock(
        {
          id: nextId(),
          type: "code",
          language,
          code: codeLines.join("\n"),
          isComplete: closed || streamFinished,
        },
        i,
      );
      continue;
    }

    // 3. Display math block: $$ ... $$
    if (trimmed.startsWith("$$")) {
      const afterOpen = trimmed.slice(2);
      const mathLines: string[] = [];
      let closed = false;

      if (afterOpen.trim().endsWith("$$") && afterOpen.trim().length >= 2) {
        const inner = afterOpen.trim().slice(0, -2).trim();
        if (inner) mathLines.push(inner);
        closed = true;
        i++;
      } else {
        if (afterOpen.trim()) mathLines.push(afterOpen.trim());
        i++;
        while (i < lines.length) {
          const cur = lines[i];
          const curTrim = cur.trim();
          const closeIdx = curTrim.indexOf("$$");
          if (closeIdx !== -1) {
            const before = curTrim.slice(0, closeIdx).trim();
            if (before) mathLines.push(before);
            closed = true;
            i++;
            break;
          }
          // Hide single partial `$` closing marker on last streaming line
          if (!streamFinished && i === lines.length - 1 && curTrim === "$") {
            i++;
            break;
          }
          mathLines.push(cur);
          i++;
        }
      }

      commitBlock(
        {
          id: nextId(),
          type: "math",
          tex: mathLines.join("\n").trim(),
          display: true,
          isComplete: closed || streamFinished,
        },
        i,
      );
      continue;
    }

    // 4. Thematic break
    if (isThematicBreak(trimmed)) {
      i++;
      commitBlock(
        { id: nextId(), type: "thematic_break", isComplete: true },
        i,
      );
      continue;
    }

    // 5. ATX Heading
    const headingMatch = line.match(/^(#{1,6})\s+(.*)$/);
    if (headingMatch) {
      const isComplete = streamFinished || !isLastLine;
      const rawText = headingMatch[2].trim();
      const text = isComplete ? rawText : healInlineMarkdown(rawText);
      const block: StreamBlock = {
        id: nextId(),
        type: "heading",
        level: headingMatch[1].length as 1 | 2 | 3 | 4 | 5 | 6,
        text,
        isComplete,
      };
      if (parseInlines) {
        block.inlines = parseInlineMarkdown(text);
      }
      i++;
      commitBlock(block, i);
      continue;
    }

    // 6. Table (header row + full or partial separator row + optional data rows)
    if (startsTable(lines, i, streamFinished)) {
      const headers = splitTableRow(line).map((cell) => healInlineMarkdown(cell));
      const rows: string[][] = [];
      const sepIsFull = isTableSeparator(lines[i + 1]);
      i += 2;
      if (sepIsFull) {
        while (i < lines.length && lines[i].trim() !== "" && lines[i].includes("|")) {
          rows.push(splitTableRow(lines[i]).map((cell) => healInlineMarkdown(cell)));
          i++;
        }
      }
      const isComplete = streamFinished || (sepIsFull && i < lines.length);
      const block: StreamBlock = {
        id: nextId(),
        type: "table",
        headers,
        rows,
        isComplete,
      };
      if (parseInlines) {
        block.headerInlines = headers.map((h) => parseInlineMarkdown(h));
        block.rowInlines = rows.map((row) => row.map((cell) => parseInlineMarkdown(cell)));
      }
      commitBlock(block, i);
      continue;
    }

    // 7. Blockquote
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      const isComplete = streamFinished || i < lines.length;
      const joined = quoteLines.join("\n");
      const text = isComplete ? joined : healInlineMarkdown(joined);
      const block: StreamBlock = {
        id: nextId(),
        type: "blockquote",
        text,
        isComplete,
      };
      if (parseInlines) {
        block.inlines = parseInlineMarkdown(text);
      }
      commitBlock(block, i);
      continue;
    }

    // 8. Ordered / Unordered List
    const listStart = isListItem(line);
    if (listStart) {
      const ordered = listStart.ordered;
      const items: string[] = [];
      while (i < lines.length) {
        const item = isListItem(lines[i]);
        if (!item || item.ordered !== ordered) break;
        items.push(item.text);
        i++;
      }
      const isComplete = streamFinished || i < lines.length;
      if (!isComplete && items.length > 0) {
        items[items.length - 1] = healInlineMarkdown(items[items.length - 1]);
      }
      const block: StreamBlock = {
        id: nextId(),
        type: "list",
        ordered,
        items,
        isComplete,
      };
      if (parseInlines) {
        block.itemInlines = items.map((item) => parseInlineMarkdown(item));
      }
      commitBlock(block, i);
      continue;
    }

    // 9. Paragraph
    const paraLines: string[] = [line];
    i++;
    while (i < lines.length) {
      const next = lines[i];
      const nextTrim = next.trim();
      if (
        nextTrim === "" ||
        nextTrim.startsWith("```") ||
        nextTrim.startsWith("$$") ||
        nextTrim.startsWith(THINK_OPEN) ||
        nextTrim.startsWith(">") ||
        isThematicBreak(nextTrim) ||
        /^#{1,6}\s+/.test(next) ||
        isListItem(next) !== null ||
        startsTable(lines, i, streamFinished)
      ) {
        break;
      }
      paraLines.push(next);
      i++;
    }

    const isComplete = streamFinished || i < lines.length;
    const rawPara = paraLines.join("\n");
    const text = isComplete ? rawPara : healInlineMarkdown(rawPara);
    const block: StreamBlock = {
      id: nextId(),
      type: "paragraph",
      text,
      isComplete,
    };
    if (parseInlines) {
      block.inlines = parseInlineMarkdown(text);
    }
    commitBlock(block, i);
  }

  return { blocks, newlyFrozenCount, consumedLines };
}

/**
 * Creates a stateful, incremental streaming partial-markdown parser.
 * Push token chunks as they arrive from any LLM API and call `finish()` when done.
 * Completed blocks are frozen with stable object references for O(active-block) updates.
 */
export function createStreamParser(options: StreamParserOptions = {}): StreamParser {
  const parseInlines = options.parseInlines ?? false;

  let raw = "";
  let normalized = "";
  let isComplete = false;
  let frozenBlocks: StreamBlock[] = [];
  let frozenCharOffset = 0;
  let cachedBlocks: StreamBlock[] = [];

  const getSnapshot = (): StreamSnapshot => ({
    blocks: cachedBlocks,
    raw,
    isComplete,
    frozenCount: frozenBlocks.length,
  });

  const advance = (streamFinished: boolean): StreamSnapshot => {
    const tail = normalized.slice(frozenCharOffset);
    const tailLines = tail.length === 0 ? [] : tail.split("\n");

    const { blocks, newlyFrozenCount, consumedLines } = parseTail(
      tailLines,
      0,
      frozenBlocks.length,
      streamFinished,
      parseInlines,
    );

    if (newlyFrozenCount > 0) {
      for (let k = 0; k < newlyFrozenCount; k++) {
        frozenBlocks.push(blocks[k]);
      }
      // Advance character offset past the exact lines consumed by newly frozen blocks.
      if (consumedLines >= tailLines.length) {
        frozenCharOffset = normalized.length;
      } else {
        let offset = frozenCharOffset;
        for (let l = 0; l < consumedLines; l++) {
          offset += tailLines[l].length + 1; // +1 for '\n'
        }
        frozenCharOffset = Math.min(offset, normalized.length);
      }
    }

    // Build snapshot reusing frozen block references identically.
    const activeBlocks = blocks.slice(newlyFrozenCount);
    cachedBlocks = activeBlocks.length === 0 ? frozenBlocks.slice() : frozenBlocks.concat(activeBlocks);
    return getSnapshot();
  };

  return {
    push(chunk: string): StreamSnapshot {
      if (!chunk) return getSnapshot();
      isComplete = false;
      raw += chunk;
      // Handle CRLF split across chunk boundaries safely
      const normalizedChunk = chunk.replace(/\r\n/g, "\n");
      if (normalized.endsWith("\r") && normalizedChunk.startsWith("\n")) {
        normalized = normalized.slice(0, -1) + normalizedChunk;
      } else {
        normalized += normalizedChunk;
      }
      return advance(false);
    },

    finish(): StreamSnapshot {
      isComplete = true;
      return advance(true);
    },

    reset(): void {
      raw = "";
      normalized = "";
      isComplete = false;
      frozenBlocks = [];
      frozenCharOffset = 0;
      cachedBlocks = [];
    },

    getSnapshot,
  };
}
