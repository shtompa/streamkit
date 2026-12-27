export type InlineNode =
  | { type: "text"; value: string }
  | { type: "strong"; children: InlineNode[] }
  | { type: "emphasis"; children: InlineNode[] }
  | { type: "strikethrough"; children: InlineNode[] }
  | { type: "code"; value: string }
  | { type: "math"; tex: string }
  | { type: "link"; label: string; url: string; children: InlineNode[] }
  | { type: "image"; alt: string; url: string };

export type HeadingBlock = {
  id: string;
  type: "heading";
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
  inlines?: InlineNode[];
  isComplete: boolean;
};

export type ParagraphBlock = {
  id: string;
  type: "paragraph";
  text: string;
  inlines?: InlineNode[];
  isComplete: boolean;
};

export type CodeBlock = {
  id: string;
  type: "code";
  language: string;
  code: string;
  isComplete: boolean;
};

export type MathBlock = {
  id: string;
  type: "math";
  tex: string;
  display: true;
  isComplete: boolean;
};

export type TableAlign = "left" | "center" | "right" | null;

export type ListBlock = {
  id: string;
  type: "list";
  ordered: boolean;
  items: string[];
  /** Optional task list state per item (`true` = `[x]`, `false` = `[ ]`, `null` = normal item). */
  checked?: (boolean | null)[];
  itemInlines?: InlineNode[][];
  isComplete: boolean;
};

export type BlockquoteBlock = {
  id: string;
  type: "blockquote";
  text: string;
  inlines?: InlineNode[];
  isComplete: boolean;
};

export type TableBlock = {
  id: string;
  type: "table";
  headers: string[];
  rows: string[][];
  align?: TableAlign[];
  headerInlines?: InlineNode[][];
  rowInlines?: InlineNode[][][];
  isComplete: boolean;
};

export type ThinkingBlock = {
  id: string;
  type: "thinking";
  text: string;
  isComplete: boolean;
};

export type ThematicBreakBlock = {
  id: string;
  type: "thematic_break";
  isComplete: true;
};

export type StreamBlock =
  | HeadingBlock
  | ParagraphBlock
  | CodeBlock
  | MathBlock
  | ListBlock
  | BlockquoteBlock
  | TableBlock
  | ThinkingBlock
  | ThematicBreakBlock;

export type StreamSnapshot = {
  blocks: StreamBlock[];
  raw: string;
  isComplete: boolean;
  frozenCount: number;
};

export type StreamParserOptions = {
  /** Parse lightweight inline AST nodes (`inlines`) onto text-bearing blocks. Default: false. */
  parseInlines?: boolean;
};

export type StreamParser = {
  push(chunk: string): StreamSnapshot;
  finish(): StreamSnapshot;
  reset(): void;
  getSnapshot(): StreamSnapshot;
};
