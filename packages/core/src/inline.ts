import type { InlineNode } from "./types.ts";

function pushText(nodes: InlineNode[], value: string): void {
  if (!value) return;
  const last = nodes[nodes.length - 1];
  if (last && last.type === "text") {
    last.value += value;
  } else {
    nodes.push({ type: "text", value });
  }
}

function isWordChar(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9]/.test(ch);
}

function findClosingBackticks(str: string, from: number, len: number): number {
  let i = from;
  while (i < str.length) {
    if (str[i] === "\\") {
      i += 2;
      continue;
    }
    if (str[i] === "`") {
      let run = 0;
      while (i + run < str.length && str[i + run] === "`") run++;
      if (run === len) return i;
      i += run;
      continue;
    }
    i++;
  }
  return -1;
}

function findClosingBracket(str: string, from: number): number {
  let depth = 1;
  for (let i = from; i < str.length; i++) {
    if (str[i] === "\\") {
      i++;
      continue;
    }
    if (str[i] === "[") depth++;
    else if (str[i] === "]") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function findClosingParen(str: string, from: number): number {
  let depth = 1;
  for (let i = from; i < str.length; i++) {
    if (str[i] === "\\") {
      i++;
      continue;
    }
    if (str[i] === "(") depth++;
    else if (str[i] === ")") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function isLikelyInlineMath(str: string, pos: number): boolean {
  const next = str[pos + 1];
  if (!next || /\s/.test(next)) return false;
  const rest = str.slice(pos + 1);
  if (/^\d+(?:[.,]\d+)*(?:$|[\s,.;:!?)/])/.test(rest)) return false;
  return true;
}

/**
 * Finds the matching closing double-delimiter (`**`, `__`, `~~`) while skipping
 * backslash escapes, inline code spans, and single-delimiter runs properly so
 * `**bold *ital***` matches the trailing `**` (leaving `*ital*` nested inside).
 */
function findClosingDouble(str: string, from: number, ch: string, intrawordGuard: boolean): number {
  let openSingle = false;
  let i = from;

  while (i < str.length) {
    if (str[i] === "\\") {
      i += 2;
      continue;
    }
    if (str[i] === "`") {
      let run = 0;
      while (i + run < str.length && str[i + run] === "`") run++;
      const close = findClosingBackticks(str, i + run, run);
      if (close !== -1) {
        i = close + run;
        continue;
      }
      i += run;
      continue;
    }
    if (str[i] === ch) {
      let run = 0;
      while (i + run < str.length && str[i + run] === ch) run++;
      if (run >= 2) {
        const canClose = !intrawordGuard || !isWordChar(str[i + run]);
        if (canClose) {
          // For `***` when a single delimiter is open inside, keep the first `*`
          // to close the inner emphasis and use the trailing `**` to close strong.
          if (run >= 3 && openSingle) {
            return i + run - 2;
          }
          return i;
        }
      } else if (run === 1) {
        if (!intrawordGuard || (!isWordChar(str[i - 1]) && !openSingle) || (!isWordChar(str[i + 1]) && openSingle)) {
          openSingle = !openSingle;
        }
      }
      i += run;
      continue;
    }
    i++;
  }
  return -1;
}

function findClosingSingle(str: string, from: number, ch: string, intrawordGuard: boolean): number {
  let i = from;
  while (i < str.length) {
    if (str[i] === "\\") {
      i += 2;
      continue;
    }
    if (str[i] === "`") {
      let run = 0;
      while (i + run < str.length && str[i + run] === "`") run++;
      const close = findClosingBackticks(str, i + run, run);
      if (close !== -1) {
        i = close + run;
        continue;
      }
      i += run;
      continue;
    }
    if (str[i] === ch) {
      let run = 0;
      while (i + run < str.length && str[i + run] === ch) run++;
      if (run === 1) {
        if (!intrawordGuard || !isWordChar(str[i + 1])) {
          return i;
        }
      }
      i += run;
      continue;
    }
    i++;
  }
  return -1;
}

/**
 * Parses (already-healed) inline Markdown into a lightweight, zero-dependency
 * InlineNode[] AST for identical rendering across Web, RN, Compose, Flutter, and SwiftUI.
 */
export function parseInlineMarkdown(input: string): InlineNode[] {
  const nodes: InlineNode[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];

    // Escaped character
    if (ch === "\\" && i + 1 < input.length) {
      pushText(nodes, input[i + 1]);
      i += 2;
      continue;
    }

    // Inline code span (supports multi-backtick runs)
    if (ch === "`") {
      let run = 0;
      while (i + run < input.length && input[i + run] === "`") run++;
      const close = findClosingBackticks(input, i + run, run);
      if (close !== -1) {
        let code = input.slice(i + run, close);
        // CommonMark rule: strip one leading/trailing space if both present and non-empty
        if (code.length >= 2 && code.startsWith(" ") && code.endsWith(" ") && code.trim().length > 0) {
          code = code.slice(1, -1);
        }
        nodes.push({ type: "code", value: code });
        i = close + run;
        continue;
      }
      pushText(nodes, input.slice(i, i + run));
      i += run;
      continue;
    }

    // Inline math ($...$)
    if (ch === "$" && input[i + 1] !== "$" && isLikelyInlineMath(input, i)) {
      let close = -1;
      for (let j = i + 1; j < input.length; j++) {
        if (input[j] === "\\") {
          j++;
          continue;
        }
        if (input[j] === "$") {
          close = j;
          break;
        }
      }
      if (close !== -1 && close > i + 1) {
        nodes.push({ type: "math", tex: input.slice(i + 1, close) });
        i = close + 1;
        continue;
      }
    }

    // Image ![alt](url)
    if (ch === "!" && input[i + 1] === "[") {
      const altEnd = findClosingBracket(input, i + 2);
      if (altEnd !== -1 && input[altEnd + 1] === "(") {
        const urlEnd = findClosingParen(input, altEnd + 2);
        if (urlEnd !== -1) {
          nodes.push({
            type: "image",
            alt: input.slice(i + 2, altEnd),
            url: input.slice(altEnd + 2, urlEnd).trim(),
          });
          i = urlEnd + 1;
          continue;
        }
      }
    }

    // Link [label](url)
    if (ch === "[") {
      const labelEnd = findClosingBracket(input, i + 1);
      if (labelEnd !== -1 && input[labelEnd + 1] === "(") {
        const urlEnd = findClosingParen(input, labelEnd + 2);
        if (urlEnd !== -1) {
          const label = input.slice(i + 1, labelEnd);
          const url = input.slice(labelEnd + 2, urlEnd).trim();
          nodes.push({
            type: "link",
            label,
            url,
            children: parseInlineMarkdown(label),
          });
          i = urlEnd + 1;
          continue;
        }
      }
    }

    // Strong + Emphasis (***...***)
    if (input.startsWith("***", i)) {
      const close = input.indexOf("***", i + 3);
      if (close !== -1) {
        const inner = input.slice(i + 3, close);
        nodes.push({
          type: "strong",
          children: [{ type: "emphasis", children: parseInlineMarkdown(inner) }],
        });
        i = close + 3;
        continue;
      }
    }

    // Strong (**...**)
    if (input.startsWith("**", i)) {
      const close = findClosingDouble(input, i + 2, "*", false);
      if (close !== -1) {
        nodes.push({
          type: "strong",
          children: parseInlineMarkdown(input.slice(i + 2, close)),
        });
        i = close + 2;
        continue;
      }
    }

    // Strong (__...__) with intraword guard
    if (input.startsWith("__", i) && !isWordChar(input[i - 1])) {
      const close = findClosingDouble(input, i + 2, "_", true);
      if (close !== -1) {
        nodes.push({
          type: "strong",
          children: parseInlineMarkdown(input.slice(i + 2, close)),
        });
        i = close + 2;
        continue;
      }
    }

    // Strikethrough (~~...~~)
    if (input.startsWith("~~", i)) {
      const close = findClosingDouble(input, i + 2, "~", false);
      if (close !== -1) {
        nodes.push({
          type: "strikethrough",
          children: parseInlineMarkdown(input.slice(i + 2, close)),
        });
        i = close + 2;
        continue;
      }
    }

    // Emphasis (*...*)
    if (ch === "*") {
      const close = findClosingSingle(input, i + 1, "*", false);
      if (close !== -1) {
        nodes.push({
          type: "emphasis",
          children: parseInlineMarkdown(input.slice(i + 1, close)),
        });
        i = close + 1;
        continue;
      }
    }

    // Emphasis (_..._) with intraword guard
    if (ch === "_" && !isWordChar(input[i - 1])) {
      const close = findClosingSingle(input, i + 1, "_", true);
      if (close !== -1) {
        nodes.push({
          type: "emphasis",
          children: parseInlineMarkdown(input.slice(i + 1, close)),
        });
        i = close + 1;
        continue;
      }
    }

    pushText(nodes, ch);
    i++;
  }

  return nodes;
}
