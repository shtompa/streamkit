type EmphasisMarker = "***" | "**" | "*" | "__" | "_" | "~~" | "$";

function countRun(str: string, start: number, ch: string): number {
  let end = start;
  while (end < str.length && str[end] === ch) {
    end++;
  }
  return end - start;
}

function isWordChar(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9]/.test(ch);
}

/**
 * Heuristic to avoid treating currency values like "$100" or "$5.99" as inline math openers.
 */
function isLikelyMathOpener(str: string, pos: number): boolean {
  const next = str[pos + 1];
  if (!next || /\s/.test(next)) return false;

  const rest = str.slice(pos + 1);
  if (/^\d+(?:[.,]\d+)*(?:$|[\s,.;:!?)/])/.test(rest)) {
    return false;
  }
  return true;
}

function toggleStack(stack: EmphasisMarker[], marker: EmphasisMarker): void {
  const idx = stack.lastIndexOf(marker);
  if (idx !== -1) {
    stack.splice(idx);
    return;
  }
  stack.push(marker);
}

/**
 * Safely heals incomplete inline Markdown syntax using a stack-based scanner
 * so streaming tokens do not flicker raw markers (`**`, `*`, `__`, `_`, `~~`,
 * `` ` ``, `$`, partial `[label](url`, or partial `![alt](url`).
 */
export function healInlineMarkdown(input: string): string {
  if (!input) return input;

  // 1. Strip incomplete trailing image `![alt](https://...` -> ""
  //    Must run before link stripping so the leading `!` is not left behind.
  let text = input.replace(/!\[[^\]\n]*\]\([^)\n]*$/, "");

  // 2. Strip incomplete trailing link `[label](https://...` -> `label`
  text = text.replace(/\[([^\]\n]+)\]\([^)\n]*$/, "$1");

  // 3. Scan with exact backtick run tracking and LIFO emphasis/math stack
  let openCodeRun = 0;
  let inMath = false;
  const stack: EmphasisMarker[] = [];

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    // Skip backslash-escaped character
    if (ch === "\\" && i + 1 < text.length) {
      i++;
      continue;
    }

    // Backtick code spans (supports multi-backtick runs like `` `code` ``)
    if (ch === "`") {
      const run = countRun(text, i, "`");
      if (openCodeRun === 0) {
        if (!inMath) {
          openCodeRun = run;
        }
      } else if (run === openCodeRun) {
        openCodeRun = 0;
      }
      i += run - 1;
      continue;
    }

    if (openCodeRun > 0) continue;

    // Inline math ($...$) — ignore $$ (handled at block level) and currency values
    if (ch === "$") {
      const run = countRun(text, i, "$");
      if (run === 1) {
        if (inMath) {
          inMath = false;
          toggleStack(stack, "$");
        } else if (isLikelyMathOpener(text, i)) {
          inMath = true;
          stack.push("$");
        }
      } else {
        i += run - 1;
      }
      continue;
    }

    if (inMath) continue;

    // Asterisk emphasis delimiters
    if (ch === "*") {
      const run = countRun(text, i, "*");
      if (run >= 3) {
        toggleStack(stack, "***");
        i += 2;
      } else if (run === 2) {
        toggleStack(stack, "**");
        i += 1;
      } else {
        toggleStack(stack, "*");
      }
      continue;
    }

    // Underscore emphasis delimiters (intraword-safe: ignores foo_bar_baz)
    if (ch === "_") {
      const run = countRun(text, i, "_");
      const prev = text[i - 1];
      const next = text[i + run];
      const canOpen = !isWordChar(prev);
      const canClose = !isWordChar(next);

      if (run === 2) {
        const idx = stack.lastIndexOf("__");
        if (idx !== -1 && canClose) {
          stack.splice(idx);
        } else if (idx === -1 && canOpen) {
          stack.push("__");
        }
        i += 1;
      } else if (run === 1) {
        const idx = stack.lastIndexOf("_");
        if (idx !== -1 && canClose) {
          stack.splice(idx);
        } else if (idx === -1 && canOpen) {
          stack.push("_");
        }
      } else {
        i += run - 1;
      }
      continue;
    }

    if (ch === "~" && text[i + 1] === "~") {
      toggleStack(stack, "~~");
      i += 1;
    }
  }

  // Close inline code span first if dangling
  if (openCodeRun > 0) {
    text += "`".repeat(openCodeRun);
  }

  // Close open delimiters in LIFO order so nesting matches opening order
  for (let i = stack.length - 1; i >= 0; i--) {
    text += stack[i];
  }

  return text;
}
