package com.shtompa.streamkit

private val INLINE_CURRENCY_REGEX = Regex("""^\d+(?:[.,]\d+)*(?:$|[\s,.;:!?)/])""")

private fun isInlineWordChar(ch: Char?): Boolean =
    ch != null && (ch in 'A'..'Z' || ch in 'a'..'z' || ch in '0'..'9')

private fun isLikelyInlineMath(str: String, pos: Int): Boolean {
    val next = str.getOrNull(pos + 1) ?: return false
    if (next.isWhitespace()) return false
    return !INLINE_CURRENCY_REGEX.containsMatchIn(str.substring(pos + 1))
}

private fun pushText(nodes: MutableList<InlineNode>, value: String) {
    if (value.isEmpty()) return
    val last = nodes.lastOrNull()
    if (last is InlineNode.Text) {
        nodes[nodes.lastIndex] = InlineNode.Text(last.value + value)
    } else {
        nodes.add(InlineNode.Text(value))
    }
}

private fun findClosingBackticks(str: String, from: Int, len: Int): Int {
    var i = from
    while (i < str.length) {
        if (str[i] == '\\') {
            i += 2
            continue
        }
        if (str[i] == '`') {
            var run = 0
            while (i + run < str.length && str[i + run] == '`') run++
            if (run == len) return i
            i += run
            continue
        }
        i++
    }
    return -1
}

private fun findClosingBracket(str: String, from: Int): Int {
    var depth = 1
    var i = from
    while (i < str.length) {
        if (str[i] == '\\') {
            i += 2
            continue
        }
        when (str[i]) {
            '[' -> depth++
            ']' -> {
                depth--
                if (depth == 0) return i
            }
        }
        i++
    }
    return -1
}

private fun findClosingParen(str: String, from: Int): Int {
    var depth = 1
    var i = from
    while (i < str.length) {
        if (str[i] == '\\') {
            i += 2
            continue
        }
        when (str[i]) {
            '(' -> depth++
            ')' -> {
                depth--
                if (depth == 0) return i
            }
        }
        i++
    }
    return -1
}

private fun findClosingDouble(str: String, from: Int, ch: Char, intrawordGuard: Boolean): Int {
    var openSingle = false
    var i = from
    while (i < str.length) {
        if (str[i] == '\\') {
            i += 2
            continue
        }
        if (str[i] == '`') {
            var run = 0
            while (i + run < str.length && str[i + run] == '`') run++
            val close = findClosingBackticks(str, i + run, run)
            i = if (close != -1) close + run else i + run
            continue
        }
        if (str[i] == ch) {
            var run = 0
            while (i + run < str.length && str[i + run] == ch) run++
            if (run >= 2) {
                val canClose = !intrawordGuard || !isInlineWordChar(str.getOrNull(i + run))
                if (canClose) {
                    return if (run >= 3 && openSingle) i + run - 2 else i
                }
            } else if (run == 1) {
                val valid = !intrawordGuard ||
                    (!isInlineWordChar(str.getOrNull(i - 1)) && !openSingle) ||
                    (!isInlineWordChar(str.getOrNull(i + 1)) && openSingle)
                if (valid) openSingle = !openSingle
            }
            i += run
            continue
        }
        i++
    }
    return -1
}

private fun findClosingSingle(str: String, from: Int, ch: Char, intrawordGuard: Boolean): Int {
    var i = from
    while (i < str.length) {
        if (str[i] == '\\') {
            i += 2
            continue
        }
        if (str[i] == '`') {
            var run = 0
            while (i + run < str.length && str[i + run] == '`') run++
            val close = findClosingBackticks(str, i + run, run)
            i = if (close != -1) close + run else i + run
            continue
        }
        if (str[i] == ch) {
            var run = 0
            while (i + run < str.length && str[i + run] == ch) run++
            if (run == 1 && (!intrawordGuard || !isInlineWordChar(str.getOrNull(i + 1)))) {
                return i
            }
            i += run
            continue
        }
        i++
    }
    return -1
}

/**
 * Parses (already-healed) inline Markdown into a lightweight [InlineNode] AST,
 * matching `@streamkit/core`'s `parseInlineMarkdown`.
 */
fun parseInlineMarkdown(input: String): List<InlineNode> {
    val nodes = mutableListOf<InlineNode>()
    var i = 0

    while (i < input.length) {
        val ch = input[i]

        if (ch == '\\' && i + 1 < input.length) {
            pushText(nodes, input[i + 1].toString())
            i += 2
            continue
        }

        if (ch == '`') {
            var run = 0
            while (i + run < input.length && input[i + run] == '`') run++
            val close = findClosingBackticks(input, i + run, run)
            if (close != -1) {
                var code = input.substring(i + run, close)
                if (code.length >= 2 && code.startsWith(' ') && code.endsWith(' ') && code.isNotBlank()) {
                    code = code.substring(1, code.length - 1)
                }
                nodes.add(InlineNode.Code(code))
                i = close + run
                continue
            }
            pushText(nodes, input.substring(i, i + run))
            i += run
            continue
        }

        if (ch == '$' && input.getOrNull(i + 1) != '$' && isLikelyInlineMath(input, i)) {
            var close = -1
            var j = i + 1
            while (j < input.length) {
                if (input[j] == '\\') {
                    j += 2
                    continue
                }
                if (input[j] == '$') {
                    close = j
                    break
                }
                j++
            }
            if (close != -1 && close > i + 1) {
                nodes.add(InlineNode.Math(input.substring(i + 1, close)))
                i = close + 1
                continue
            }
        }

        if (ch == '!' && input.getOrNull(i + 1) == '[') {
            val altEnd = findClosingBracket(input, i + 2)
            if (altEnd != -1 && input.getOrNull(altEnd + 1) == '(') {
                val urlEnd = findClosingParen(input, altEnd + 2)
                if (urlEnd != -1) {
                    nodes.add(
                        InlineNode.Image(
                            alt = input.substring(i + 2, altEnd),
                            url = input.substring(altEnd + 2, urlEnd).trim(),
                        ),
                    )
                    i = urlEnd + 1
                    continue
                }
            }
        }

        if (ch == '[') {
            val labelEnd = findClosingBracket(input, i + 1)
            if (labelEnd != -1 && input.getOrNull(labelEnd + 1) == '(') {
                val urlEnd = findClosingParen(input, labelEnd + 2)
                if (urlEnd != -1) {
                    val label = input.substring(i + 1, labelEnd)
                    val url = input.substring(labelEnd + 2, urlEnd).trim()
                    nodes.add(InlineNode.Link(label, url, parseInlineMarkdown(label)))
                    i = urlEnd + 1
                    continue
                }
            }
        }

        if (input.startsWith("***", i)) {
            val close = input.indexOf("***", i + 3)
            if (close != -1) {
                val inner = input.substring(i + 3, close)
                nodes.add(InlineNode.Strong(listOf(InlineNode.Emphasis(parseInlineMarkdown(inner)))))
                i = close + 3
                continue
            }
        }

        if (input.startsWith("**", i)) {
            val close = findClosingDouble(input, i + 2, '*', false)
            if (close != -1) {
                nodes.add(InlineNode.Strong(parseInlineMarkdown(input.substring(i + 2, close))))
                i = close + 2
                continue
            }
        }

        if (input.startsWith("__", i) && !isInlineWordChar(input.getOrNull(i - 1))) {
            val close = findClosingDouble(input, i + 2, '_', true)
            if (close != -1) {
                nodes.add(InlineNode.Strong(parseInlineMarkdown(input.substring(i + 2, close))))
                i = close + 2
                continue
            }
        }

        if (input.startsWith("~~", i)) {
            val close = findClosingDouble(input, i + 2, '~', false)
            if (close != -1) {
                nodes.add(InlineNode.Strikethrough(parseInlineMarkdown(input.substring(i + 2, close))))
                i = close + 2
                continue
            }
        }

        if (ch == '*') {
            val close = findClosingSingle(input, i + 1, '*', false)
            if (close != -1) {
                nodes.add(InlineNode.Emphasis(parseInlineMarkdown(input.substring(i + 1, close))))
                i = close + 1
                continue
            }
        }

        if (ch == '_' && !isInlineWordChar(input.getOrNull(i - 1))) {
            val close = findClosingSingle(input, i + 1, '_', true)
            if (close != -1) {
                nodes.add(InlineNode.Emphasis(parseInlineMarkdown(input.substring(i + 1, close))))
                i = close + 1
                continue
            }
        }

        pushText(nodes, ch.toString())
        i++
    }

    return nodes
}
