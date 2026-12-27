package com.shtompa.streamkit

private val PARTIAL_IMAGE_REGEX = Regex("""!\[[^\]\n]*]\([^)\n]*$""")
private val PARTIAL_LINK_REGEX = Regex("""\[([^\]\n]+)]\([^)\n]*$""")
private val CURRENCY_REGEX = Regex("""^\d+(?:[.,]\d+)*(?:$|[\s,.;:!?)/])""")

private fun countRun(str: String, start: Int, ch: Char): Int {
    var end = start
    while (end < str.length && str[end] == ch) end++
    return end - start
}

private fun isWordChar(ch: Char?): Boolean =
    ch != null && (ch in 'A'..'Z' || ch in 'a'..'z' || ch in '0'..'9')

private fun isLikelyMathOpener(str: String, pos: Int): Boolean {
    val next = str.getOrNull(pos + 1) ?: return false
    if (next.isWhitespace()) return false
    val rest = str.substring(pos + 1)
    return !CURRENCY_REGEX.containsMatchIn(rest)
}

private fun toggleStack(stack: MutableList<String>, marker: String) {
    val idx = stack.lastIndexOf(marker)
    if (idx != -1) {
        while (stack.size > idx) stack.removeAt(stack.lastIndex)
    } else {
        stack.add(marker)
    }
}

/**
 * Safely heals incomplete inline Markdown syntax using a LIFO delimiter stack,
 * matching `@streamkit/core`'s `healInlineMarkdown`.
 */
fun healInlineMarkdown(input: String): String {
    if (input.isEmpty()) return input

    var text = PARTIAL_IMAGE_REGEX.replace(input, "")
    text = PARTIAL_LINK_REGEX.replace(text, "$1")

    var openCodeRun = 0
    var inMath = false
    val stack = mutableListOf<String>()

    var i = 0
    while (i < text.length) {
        val ch = text[i]

        if (ch == '\\' && i + 1 < text.length) {
            i += 2
            continue
        }

        if (ch == '`') {
            val run = countRun(text, i, '`')
            if (openCodeRun == 0) {
                if (!inMath) openCodeRun = run
            } else if (run == openCodeRun) {
                openCodeRun = 0
            }
            i += run
            continue
        }

        if (openCodeRun > 0) {
            i++
            continue
        }

        if (ch == '$') {
            val run = countRun(text, i, '$')
            if (run == 1) {
                if (inMath) {
                    inMath = false
                    toggleStack(stack, "$")
                } else if (isLikelyMathOpener(text, i)) {
                    inMath = true
                    stack.add("$")
                }
                i++
            } else {
                i += run
            }
            continue
        }

        if (inMath) {
            i++
            continue
        }

        if (ch == '*') {
            val run = countRun(text, i, '*')
            when {
                run >= 3 -> {
                    toggleStack(stack, "***")
                    i += 3
                }
                run == 2 -> {
                    toggleStack(stack, "**")
                    i += 2
                }
                else -> {
                    toggleStack(stack, "*")
                    i++
                }
            }
            continue
        }

        if (ch == '_') {
            val run = countRun(text, i, '_')
            val prev = text.getOrNull(i - 1)
            val next = text.getOrNull(i + run)
            val canOpen = !isWordChar(prev)
            val canClose = !isWordChar(next)

            when (run) {
                2 -> {
                    val idx = stack.lastIndexOf("__")
                    if (idx != -1 && canClose) {
                        while (stack.size > idx) stack.removeAt(stack.lastIndex)
                    } else if (idx == -1 && canOpen) {
                        stack.add("__")
                    }
                    i += 2
                }
                1 -> {
                    val idx = stack.lastIndexOf("_")
                    if (idx != -1 && canClose) {
                        while (stack.size > idx) stack.removeAt(stack.lastIndex)
                    } else if (idx == -1 && canOpen) {
                        stack.add("_")
                    }
                    i++
                }
                else -> i += run
            }
            continue
        }

        if (ch == '~' && text.getOrNull(i + 1) == '~') {
            toggleStack(stack, "~~")
            i += 2
            continue
        }

        i++
    }

    val sb = StringBuilder(text)
    if (openCodeRun > 0) {
        repeat(openCodeRun) { sb.append('`') }
    }
    for (k in stack.lastIndex downTo 0) {
        sb.append(stack[k])
    }
    return sb.toString()
}
