package com.shtompa.streamkit

private const val THINK_OPEN = "<think>"
private const val THINK_CLOSE = "</think>"

private val THEMATIC_BREAK_REGEX = Regex("""^(?:---+|\*\*\*+|___+)$""")
private val TABLE_SEP_REGEX = Regex("""^\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?$""")
private val PARTIAL_TABLE_SEP_REGEX = Regex("""^\|(?:\s*:?-*:?\s*\|?)+$""")
private val FENCE_REGEX = Regex("""^(`{3,})(.*)$""")
private val HEADING_REGEX = Regex("""^(#{1,6})\s+(.*)$""")
private val UNORDERED_LIST_REGEX = Regex("""^\s*[-*+]\s+(.*)$""")
private val ORDERED_LIST_REGEX = Regex("""^\s*\d+[.)]\s+(.*)$""")
private val TASK_PREFIX_REGEX = Regex("""^\[([ xX])]\s+(.*)$""")
private val LIST_CONTINUATION_REGEX = Regex("""^(?: {2,}|\t+)\S""")
private val ONLY_BACKTICKS_REGEX = Regex("""^`+$""")

private data class ParsedListItem(val ordered: Boolean, val text: String, val checked: Boolean?)

private fun isThematicBreak(trimmed: String): Boolean = THEMATIC_BREAK_REGEX.matches(trimmed)

private fun isTableSeparator(line: String): Boolean {
    val trimmed = line.trim()
    return trimmed.contains('-') && TABLE_SEP_REGEX.matches(trimmed)
}

private fun isPartialTableSeparator(line: String): Boolean {
    val trimmed = line.trim()
    return trimmed.startsWith('|') && trimmed.contains('-') && PARTIAL_TABLE_SEP_REGEX.matches(trimmed)
}

private fun splitTableRow(line: String): List<String> {
    val trimmed = line.trim()
    val start = if (trimmed.startsWith('|')) 1 else 0
    val end = if (trimmed.endsWith('|') && !trimmed.endsWith("\\|")) trimmed.length - 1 else trimmed.length
    val slice = trimmed.substring(start, maxOf(start, end))

    val cells = mutableListOf<String>()
    val current = StringBuilder()
    var openCodeRun = 0
    var i = 0

    while (i < slice.length) {
        val ch = slice[i]
        if (ch == '\\' && i + 1 < slice.length) {
            if (slice[i + 1] == '|') {
                current.append('|')
                i += 2
                continue
            }
            current.append(ch).append(slice[i + 1])
            i += 2
            continue
        }
        if (ch == '`') {
            var run = 0
            while (i + run < slice.length && slice[i + run] == '`') run++
            openCodeRun = when (openCodeRun) {
                0 -> run
                run -> 0
                else -> openCodeRun
            }
            repeat(run) { current.append('`') }
            i += run
            continue
        }
        if (ch == '|' && openCodeRun == 0) {
            cells.add(current.toString().trim())
            current.clear()
            i++
            continue
        }
        current.append(ch)
        i++
    }
    cells.add(current.toString().trim())
    return cells
}

private fun parseTableAlign(separatorLine: String): List<TableAlign?> =
    splitTableRow(separatorLine).map { cell ->
        val left = cell.startsWith(':')
        val right = cell.endsWith(':')
        when {
            left && right -> TableAlign.CENTER
            left -> TableAlign.LEFT
            right -> TableAlign.RIGHT
            else -> null
        }
    }

private fun parseListItem(line: String): ParsedListItem? {
    UNORDERED_LIST_REGEX.matchEntire(line)?.let { match ->
        val body = match.groupValues[1]
        val task = TASK_PREFIX_REGEX.matchEntire(body)
        return if (task != null) {
            ParsedListItem(
                ordered = false,
                text = task.groupValues[2],
                checked = task.groupValues[1].equals("x", ignoreCase = true),
            )
        } else {
            ParsedListItem(ordered = false, text = body, checked = null)
        }
    }
    ORDERED_LIST_REGEX.matchEntire(line)?.let { match ->
        return ParsedListItem(ordered = true, text = match.groupValues[1], checked = null)
    }
    return null
}

private fun isThinkOpenPrefix(trimmed: String): Boolean =
    trimmed.isNotEmpty() && trimmed.length < THINK_OPEN.length && THINK_OPEN.startsWith(trimmed)

private fun startsTable(lines: List<String>, index: Int, streamFinished: Boolean): Boolean {
    val line = lines[index]
    if (!line.contains('|') || index + 1 >= lines.size) return false
    val next = lines[index + 1]
    if (isTableSeparator(next)) return true
    return !streamFinished && index + 1 == lines.lastIndex && isPartialTableSeparator(next)
}

private fun isConfirmedBlockEnd(lines: List<String>, endLine: Int, streamFinished: Boolean): Boolean {
    if (streamFinished) return true
    if (endLine >= lines.size) return false
    if (endLine == lines.lastIndex && lines[endLine].isEmpty()) return false
    return true
}

/**
 * Stateful, incremental streaming partial-Markdown parser matching `@streamkit/core` v0.2.0.
 * Completed blocks are frozen with stable IDs and reused object references.
 */
class StreamParser(private val options: StreamParserOptions = StreamParserOptions()) {
    private var raw = ""
    private var normalized = ""
    private var isComplete = false
    private val frozenBlocks = mutableListOf<StreamBlock>()
    private var frozenCharOffset = 0
    private var cachedBlocks: List<StreamBlock> = emptyList()

    fun getSnapshot(): StreamSnapshot = StreamSnapshot(
        blocks = cachedBlocks,
        raw = raw,
        isComplete = isComplete,
        frozenCount = frozenBlocks.size,
    )

    fun push(chunk: String): StreamSnapshot {
        if (chunk.isEmpty()) return getSnapshot()
        isComplete = false
        raw += chunk
        val normChunk = chunk.replace("\r\n", "\n")
        normalized = if (normalized.endsWith('\r') && normChunk.startsWith('\n')) {
            normalized.dropLast(1) + normChunk
        } else {
            normalized + normChunk
        }
        return advance(streamFinished = false)
    }

    fun finish(): StreamSnapshot {
        isComplete = true
        return advance(streamFinished = true)
    }

    fun reset() {
        raw = ""
        normalized = ""
        isComplete = false
        frozenBlocks.clear()
        frozenCharOffset = 0
        cachedBlocks = emptyList()
    }

    private fun advance(streamFinished: Boolean): StreamSnapshot {
        val tail = normalized.substring(frozenCharOffset)
        val tailLines = if (tail.isEmpty()) emptyList() else tail.split("\n")

        val blocks = mutableListOf<StreamBlock>()
        var newlyFrozenCount = 0
        var consumedLines = 0
        var canStillFreeze = true
        var i = 0

        fun commitBlock(block: StreamBlock, endLine: Int) {
            blocks.add(block)
            if (canStillFreeze && block.isComplete && (streamFinished || endLine < tailLines.size)) {
                newlyFrozenCount++
                consumedLines = endLine
            } else {
                canStillFreeze = false
            }
        }

        fun nextId() = "block-${frozenBlocks.size + blocks.size}"

        while (i < tailLines.size) {
            val line = tailLines[i]
            val trimmed = line.trim()

            if (trimmed.isEmpty()) {
                i++
                if (canStillFreeze) consumedLines = i
                continue
            }

            val isLastLine = i == tailLines.lastIndex
            if (!streamFinished && isLastLine && isThinkOpenPrefix(trimmed)) {
                break
            }

            // 1. Thinking block
            if (trimmed.startsWith(THINK_OPEN)) {
                val firstRest = line.substring(line.indexOf(THINK_OPEN) + THINK_OPEN.length)
                val thinkLines = mutableListOf<String>()
                var closed = false

                if (firstRest.contains(THINK_CLOSE)) {
                    val body = firstRest.substring(0, firstRest.indexOf(THINK_CLOSE)).trim()
                    if (body.isNotEmpty()) thinkLines.add(body)
                    closed = true
                    i++
                } else {
                    if (firstRest.isNotBlank()) thinkLines.add(firstRest.trimStart())
                    i++
                    while (i < tailLines.size) {
                        val cur = tailLines[i]
                        val closeIdx = cur.indexOf(THINK_CLOSE)
                        if (closeIdx != -1) {
                            val before = cur.substring(0, closeIdx).trimEnd()
                            if (before.isNotEmpty()) thinkLines.add(before)
                            closed = true
                            i++
                            break
                        }
                        thinkLines.add(cur)
                        i++
                    }
                }
                commitBlock(
                    StreamBlock.Thinking(
                        id = nextId(),
                        text = thinkLines.joinToString("\n").trim(),
                        isComplete = closed || streamFinished,
                    ),
                    i,
                )
                continue
            }

            // 2. Fenced code block
            val fence = FENCE_REGEX.matchEntire(trimmed)
            if (fence != null) {
                val fenceLen = fence.groupValues[1].length
                val language = fence.groupValues[2].trim()
                val codeLines = mutableListOf<String>()
                var closed = false
                i++

                while (i < tailLines.size) {
                    val cur = tailLines[i]
                    val curTrim = cur.trim()
                    if (curTrim.length >= fenceLen && ONLY_BACKTICKS_REGEX.matches(curTrim)) {
                        closed = true
                        i++
                        break
                    }
                    if (!streamFinished && i == tailLines.lastIndex &&
                        curTrim.isNotEmpty() && curTrim.length < fenceLen &&
                        ONLY_BACKTICKS_REGEX.matches(curTrim)
                    ) {
                        i++
                        break
                    }
                    codeLines.add(cur)
                    i++
                }
                commitBlock(
                    StreamBlock.Code(
                        id = nextId(),
                        language = language,
                        code = codeLines.joinToString("\n"),
                        isComplete = closed || streamFinished,
                    ),
                    i,
                )
                continue
            }

            // 3. Display math block
            if (trimmed.startsWith("$$")) {
                val afterOpen = trimmed.substring(2)
                val mathLines = mutableListOf<String>()
                var closed = false

                if (afterOpen.trim().endsWith("$$") && afterOpen.trim().length >= 2) {
                    val inner = afterOpen.trim().dropLast(2).trim()
                    if (inner.isNotEmpty()) mathLines.add(inner)
                    closed = true
                    i++
                } else {
                    if (afterOpen.isNotBlank()) mathLines.add(afterOpen.trim())
                    i++
                    while (i < tailLines.size) {
                        val cur = tailLines[i]
                        val curTrim = cur.trim()
                        val closeIdx = curTrim.indexOf("$$")
                        if (closeIdx != -1) {
                            val before = curTrim.substring(0, closeIdx).trim()
                            if (before.isNotEmpty()) mathLines.add(before)
                            closed = true
                            i++
                            break
                        }
                        if (!streamFinished && i == tailLines.lastIndex && curTrim == "$") {
                            i++
                            break
                        }
                        mathLines.add(cur)
                        i++
                    }
                }
                commitBlock(
                    StreamBlock.Math(
                        id = nextId(),
                        tex = mathLines.joinToString("\n").trim(),
                        isComplete = closed || streamFinished,
                    ),
                    i,
                )
                continue
            }

            // 4. Thematic break
            if (isThematicBreak(trimmed)) {
                i++
                commitBlock(StreamBlock.ThematicBreak(id = nextId()), i)
                continue
            }

            // 5. Heading
            val heading = HEADING_REGEX.matchEntire(line)
            if (heading != null) {
                val blockComplete = streamFinished || !isLastLine
                val rawText = heading.groupValues[2].trim()
                val text = if (blockComplete) rawText else healInlineMarkdown(rawText)
                val inlines = if (options.parseInlines) parseInlineMarkdown(text) else null
                i++
                commitBlock(
                    StreamBlock.Heading(
                        id = nextId(),
                        level = heading.groupValues[1].length,
                        text = text,
                        inlines = inlines,
                        isComplete = blockComplete,
                    ),
                    i,
                )
                continue
            }

            // 6. Table
            if (startsTable(tailLines, i, streamFinished)) {
                val headers = splitTableRow(line).map(::healInlineMarkdown)
                val sepIsFull = isTableSeparator(tailLines[i + 1])
                val align = if (sepIsFull) parseTableAlign(tailLines[i + 1]) else null
                val rows = mutableListOf<List<String>>()
                i += 2
                if (sepIsFull) {
                    while (i < tailLines.size && tailLines[i].isNotBlank() && tailLines[i].contains('|')) {
                        rows.add(splitTableRow(tailLines[i]).map(::healInlineMarkdown))
                        i++
                    }
                }
                val blockComplete = sepIsFull && isConfirmedBlockEnd(tailLines, i, streamFinished)
                commitBlock(
                    StreamBlock.Table(
                        id = nextId(),
                        headers = headers,
                        rows = rows,
                        align = align,
                        headerInlines = if (options.parseInlines) headers.map(::parseInlineMarkdown) else null,
                        rowInlines = if (options.parseInlines) rows.map { r -> r.map(::parseInlineMarkdown) } else null,
                        isComplete = blockComplete,
                    ),
                    i,
                )
                continue
            }

            // 7. Blockquote
            if (trimmed.startsWith('>')) {
                val quoteLines = mutableListOf<String>()
                while (i < tailLines.size && tailLines[i].trim().startsWith('>')) {
                    quoteLines.add(tailLines[i].trim().removePrefix(">").removePrefix(" "))
                    i++
                }
                val blockComplete = isConfirmedBlockEnd(tailLines, i, streamFinished)
                val joined = quoteLines.joinToString("\n")
                val text = if (blockComplete) joined else healInlineMarkdown(joined)
                commitBlock(
                    StreamBlock.Blockquote(
                        id = nextId(),
                        text = text,
                        inlines = if (options.parseInlines) parseInlineMarkdown(text) else null,
                        isComplete = blockComplete,
                    ),
                    i,
                )
                continue
            }

            // 8. List (ordered, unordered, task, continuations)
            val listStart = parseListItem(line)
            if (listStart != null) {
                val ordered = listStart.ordered
                val items = mutableListOf<String>()
                val checked = mutableListOf<Boolean?>()
                var hasTaskItem = false

                while (i < tailLines.size) {
                    val item = parseListItem(tailLines[i])
                    if (item != null && item.ordered == ordered) {
                        items.add(item.text)
                        checked.add(item.checked)
                        if (item.checked != null) hasTaskItem = true
                        i++
                        continue
                    }
                    if (items.isNotEmpty() && LIST_CONTINUATION_REGEX.containsMatchIn(tailLines[i])) {
                        items[items.lastIndex] = items.last() + "\n" + tailLines[i].trim()
                        i++
                        continue
                    }
                    break
                }

                val blockComplete = isConfirmedBlockEnd(tailLines, i, streamFinished)
                if (!blockComplete && items.isNotEmpty()) {
                    items[items.lastIndex] = healInlineMarkdown(items.last())
                }
                commitBlock(
                    StreamBlock.ListBlock(
                        id = nextId(),
                        ordered = ordered,
                        items = items,
                        checked = if (hasTaskItem) checked else null,
                        itemInlines = if (options.parseInlines) items.map(::parseInlineMarkdown) else null,
                        isComplete = blockComplete,
                    ),
                    i,
                )
                continue
            }

            // 9. Paragraph
            val paraLines = mutableListOf(line)
            i++
            while (i < tailLines.size) {
                val next = tailLines[i]
                val nextTrim = next.trim()
                if (nextTrim.isEmpty() ||
                    nextTrim.startsWith("```") ||
                    nextTrim.startsWith("$$") ||
                    nextTrim.startsWith(THINK_OPEN) ||
                    nextTrim.startsWith('>') ||
                    isThematicBreak(nextTrim) ||
                    HEADING_REGEX.matches(next) ||
                    parseListItem(next) != null ||
                    startsTable(tailLines, i, streamFinished)
                ) {
                    break
                }
                paraLines.add(next)
                i++
            }
            val blockComplete = isConfirmedBlockEnd(tailLines, i, streamFinished)
            val rawPara = paraLines.joinToString("\n")
            val text = if (blockComplete) rawPara else healInlineMarkdown(rawPara)
            commitBlock(
                StreamBlock.Paragraph(
                    id = nextId(),
                    text = text,
                    inlines = if (options.parseInlines) parseInlineMarkdown(text) else null,
                    isComplete = blockComplete,
                ),
                i,
            )
        }

        if (newlyFrozenCount > 0) {
            for (k in 0 until newlyFrozenCount) {
                frozenBlocks.add(blocks[k])
            }
            if (consumedLines >= tailLines.size) {
                frozenCharOffset = normalized.length
            } else {
                var offset = frozenCharOffset
                for (l in 0 until consumedLines) {
                    offset += tailLines[l].length + 1
                }
                frozenCharOffset = minOf(offset, normalized.length)
            }
        }

        val activeBlocks = blocks.subList(newlyFrozenCount, blocks.size)
        cachedBlocks = if (activeBlocks.isEmpty()) frozenBlocks.toList() else frozenBlocks + activeBlocks
        return getSnapshot()
    }
}
