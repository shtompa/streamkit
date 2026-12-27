type EmphasisMarker = "***" | "**" | "*" | "~~" | "$";

function countRun(str: string, start: number, ch: string): number {
  let end = start;
  while (end < str.length && str[end] === ch) {
    end++;
  }
  return end - start;
}

/**
 * Heuristic to avoid treating currency values like "$100" or "$5.99" as inline math openers.
 * A `$` is treated as math only if:
 * - it is not followed by whitespace
 * - it is not followed solely by digits/currency punctuation up to whitespace/end
 */
function isLikelyMathOpener(str: string, pos: number): boolean {
  const next = str[pos + 1];
  if (!next || /\s/.test(next)) return false;

  // Check if it looks like a currency token (e.g., $100, $1,200.50, $9/mo)
  const rest = str.slice(pos + 1);
  if (/^\d+(?:[.,]\d+)*(?:$|[\s,.;:!?)/])/.test(rest)) {
    // Only treat as math if there is a clear math operator/closing $ later on the same line
    // Actually if someone writes "$100 and $200", both start with digits.
    return false;
  }
  return true;
}

function toggleStack(stack: EmphasisMarker[], marker: EmphasisMarker): void {
  const idx = stack.lastIndexOf(marker);
  if (idx !== -1) {
    // Pop matching opener and anything orphaned inside it
    stack.splice(idx);
    return;
  }
  stack.push(marker);
}

/**
 * Safely heals incomplete inline Markdown syntax using a stack-based scanner
 * so streaming tokens do not flicker raw markers (`**`, `*`, `~~`, `` ` ``,
 * `$`, partial `[label](url`, or partial `![alt](url`).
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

    // Emphasis / strikethrough delimiters
    if (ch === "*") {
      const run = countRun(text, i, "*");
      if (run >= 3) {
        toggleStack(stack, "***");
        i += 2; // consume 3 chars; any extra * will be handled next iteration
      } else if (run === 2) {
        toggleStack(stack, "**");
        i += 1;
      } else {
        toggleStack(stack, "*");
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
