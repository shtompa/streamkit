import Foundation

private let thinkOpen = "<think>"
private let thinkClose = "</think>"

private func matches(_ text: String, _ pattern: String) -> Bool {
    text.range(of: pattern, options: .regularExpression) != nil
}

private func isThematicBreak(_ trimmed: String) -> Bool {
    matches(trimmed, #"^(?:---+|\*\*\*+|___+)$"#)
}

private func isTableSeparator(_ line: String) -> Bool {
    let trimmed = line.trimmingCharacters(in: .whitespaces)
    return trimmed.contains("-") && matches(trimmed, #"^\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?$"#)
}

private func isPartialTableSeparator(_ line: String) -> Bool {
    let trimmed = line.trimmingCharacters(in: .whitespaces)
    return trimmed.hasPrefix("|") && trimmed.contains("-") && matches(trimmed, #"^\|(?:\s*:?-*:?\s*\|?)+$"#)
}

private func splitTableRow(_ line: String) -> [String] {
    let trimmed = line.trimmingCharacters(in: .whitespaces)
    var inner = trimmed
    if inner.hasPrefix("|") { inner.removeFirst() }
    if inner.hasSuffix("|") && !trimmed.hasSuffix("\\|") { inner.removeLast() }

    let chars = Array(inner)
    var cells: [String] = []
    var current = ""
    var openCodeRun = 0
    var i = 0

    while i < chars.count {
        let ch = chars[i]
        if ch == "\\" && i + 1 < chars.count {
            if chars[i + 1] == "|" {
                current.append("|")
                i += 2
                continue
            }
            current.append(ch)
            current.append(chars[i + 1])
            i += 2
            continue
        }
        if ch == "`" {
            var run = 0
            while i + run < chars.count && chars[i + run] == "`" { run += 1 }
            if openCodeRun == 0 {
                openCodeRun = run
            } else if run == openCodeRun {
                openCodeRun = 0
            }
            current += String(repeating: "`", count: run)
            i += run
            continue
        }
        if ch == "|" && openCodeRun == 0 {
            cells.append(current.trimmingCharacters(in: .whitespaces))
            current = ""
            i += 1
            continue
        }
        current.append(ch)
        i += 1
    }
    cells.append(current.trimmingCharacters(in: .whitespaces))
    return cells
}

private func parseTableAlign(_ separatorLine: String) -> [TableAlign?] {
    splitTableRow(separatorLine).map { cell in
        let left = cell.hasPrefix(":")
        let right = cell.hasSuffix(":")
        if left && right { return .center }
        if left { return .left }
        if right { return .right }
        return nil
    }
}

private func parseListItem(_ line: String) -> (ordered: Bool, text: String, checked: Bool?)? {
    if let range = line.range(of: #"^\s*[-*+]\s+"#, options: .regularExpression) {
        let body = String(line[range.upperBound...])
        if let taskRange = body.range(of: #"^\[([ xX])\]\s+"#, options: .regularExpression) {
            let marker = String(body[taskRange])
            let checked = marker.contains("x") || marker.contains("X")
            return (false, String(body[taskRange.upperBound...]), checked)
        }
        return (false, body, nil)
    }
    if let range = line.range(of: #"^\s*\d+[.)]\s+"#, options: .regularExpression) {
        return (true, String(line[range.upperBound...]), nil)
    }
    return nil
}

private func isListContinuation(_ line: String) -> Bool {
    matches(line, #"^(?: {2,}|\t+)\S"#)
}

private func isThinkOpenPrefix(_ trimmed: String) -> Bool {
    !trimmed.isEmpty && trimmed.count < thinkOpen.count && thinkOpen.hasPrefix(trimmed)
}

private func startsTable(_ lines: [String], at index: Int, streamFinished: Bool) -> Bool {
    let line = lines[index]
    guard line.contains("|"), index + 1 < lines.count else { return false }
    let next = lines[index + 1]
    if isTableSeparator(next) { return true }
    return !streamFinished && index + 1 == lines.count - 1 && isPartialTableSeparator(next)
}

private func isConfirmedBlockEnd(_ lines: [String], endLine: Int, streamFinished: Bool) -> Bool {
    if streamFinished { return true }
    if endLine >= lines.count { return false }
    if endLine == lines.count - 1 && lines[endLine].isEmpty { return false }
    return true
}

/// Stateful, incremental streaming partial-Markdown parser matching `@streamkit/core` v0.2.0.
public final class StreamParser {
    private let options: StreamParserOptions
    private var raw = ""
    private var normalized = ""
    private var isComplete = false
    private var frozenBlocks: [StreamBlock] = []
    private var frozenCharOffset = 0
    private var cachedBlocks: [StreamBlock] = []

    public init(options: StreamParserOptions = StreamParserOptions()) {
        self.options = options
    }

    public func getSnapshot() -> StreamSnapshot {
        StreamSnapshot(
            blocks: cachedBlocks,
            raw: raw,
            isComplete: isComplete,
            frozenCount: frozenBlocks.count
        )
    }

    @discardableResult
    public func push(_ chunk: String) -> StreamSnapshot {
        guard !chunk.isEmpty else { return getSnapshot() }
        isComplete = false
        raw += chunk
        let normChunk = chunk.replacingOccurrences(of: "\r\n", with: "\n")
        if normalized.hasSuffix("\r") && normChunk.hasPrefix("\n") {
            normalized.removeLast()
        }
        normalized += normChunk
        return advance(streamFinished: false)
    }

    @discardableResult
    public func finish() -> StreamSnapshot {
        isComplete = true
        return advance(streamFinished: true)
    }

    public func reset() {
        raw = ""
        normalized = ""
        isComplete = false
        frozenBlocks.removeAll()
        frozenCharOffset = 0
        cachedBlocks.removeAll()
    }

    private func advance(streamFinished: Bool) -> StreamSnapshot {
        let startIdx = normalized.index(normalized.startIndex, offsetBy: min(frozenCharOffset, normalized.count))
        let tail = String(normalized[startIdx...])
        let tailLines: [String] = tail.isEmpty ? [] : tail.components(separatedBy: "\n")

        var blocks: [StreamBlock] = []
        var newlyFrozenCount = 0
        var consumedLines = 0
        var canStillFreeze = true
        var i = 0

        func commit(_ block: StreamBlock, endLine: Int) {
            blocks.append(block)
            if canStillFreeze && block.isComplete && (streamFinished || endLine < tailLines.count) {
                newlyFrozenCount += 1
                consumedLines = endLine
            } else {
                canStillFreeze = false
            }
        }

        func nextId() -> String {
            "block-\(frozenBlocks.count + blocks.count)"
        }

        while i < tailLines.count {
            let line = tailLines[i]
            let trimmed = line.trimmingCharacters(in: .whitespaces)

            if trimmed.isEmpty {
                i += 1
                if canStillFreeze { consumedLines = i }
                continue
            }

            let isLastLine = i == tailLines.count - 1
            if !streamFinished && isLastLine && isThinkOpenPrefix(trimmed) {
                break
            }

            // 1. Thinking block
            if trimmed.hasPrefix(thinkOpen) {
                let openRange = line.range(of: thinkOpen)!
                let firstRest = String(line[openRange.upperBound...])
                var thinkLines: [String] = []
                var closed = false

                if let closeRange = firstRest.range(of: thinkClose) {
                    let body = String(firstRest[..<closeRange.lowerBound]).trimmingCharacters(in: .whitespaces)
                    if !body.isEmpty { thinkLines.append(body) }
                    closed = true
                    i += 1
                } else {
                    if !firstRest.trimmingCharacters(in: .whitespaces).isEmpty {
                        thinkLines.append(String(firstRest.drop(while: { $0.isWhitespace })))
                    }
                    i += 1
                    while i < tailLines.count {
                        let cur = tailLines[i]
                        if let closeRange = cur.range(of: thinkClose) {
                            let before = String(cur[..<closeRange.lowerBound]).replacingOccurrences(of: #"\s+$"#, with: "", options: .regularExpression)
                            if !before.isEmpty { thinkLines.append(before) }
                            closed = true
                            i += 1
                            break
                        }
                        thinkLines.append(cur)
                        i += 1
                    }
                }
                commit(
                    .thinking(
                        id: nextId(),
                        text: thinkLines.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines),
                        isComplete: closed || streamFinished
                    ),
                    endLine: i
                )
                continue
            }

            // 2. Fenced code block
            if let fenceRange = trimmed.range(of: #"^`{3,}"#, options: .regularExpression) {
                let fenceLen = trimmed[fenceRange].count
                let language = String(trimmed[fenceRange.upperBound...]).trimmingCharacters(in: .whitespaces)
                var codeLines: [String] = []
                var closed = false
                i += 1

                while i < tailLines.count {
                    let cur = tailLines[i]
                    let curTrim = cur.trimmingCharacters(in: .whitespaces)
                    if curTrim.count >= fenceLen && matches(curTrim, #"^`+$"#) {
                        closed = true
                        i += 1
                        break
                    }
                    if !streamFinished && i == tailLines.count - 1 &&
                        !curTrim.isEmpty && curTrim.count < fenceLen && matches(curTrim, #"^`+$"#) {
                        i += 1
                        break
                    }
                    codeLines.append(cur)
                    i += 1
                }
                commit(
                    .code(id: nextId(), language: language, code: codeLines.joined(separator: "\n"), isComplete: closed || streamFinished),
                    endLine: i
                )
                continue
            }

            // 3. Display math block
            if trimmed.hasPrefix("$$") {
                let afterOpen = String(trimmed.dropFirst(2))
                let afterTrim = afterOpen.trimmingCharacters(in: .whitespaces)
                var mathLines: [String] = []
                var closed = false

                if afterTrim.hasSuffix("$$") && afterTrim.count >= 2 {
                    let inner = String(afterTrim.dropLast(2)).trimmingCharacters(in: .whitespaces)
                    if !inner.isEmpty { mathLines.append(inner) }
                    closed = true
                    i += 1
                } else {
                    if !afterTrim.isEmpty { mathLines.append(afterTrim) }
                    i += 1
                    while i < tailLines.count {
                        let cur = tailLines[i]
                        let curTrim = cur.trimmingCharacters(in: .whitespaces)
                        if let closeRange = curTrim.range(of: "$$") {
                            let before = String(curTrim[..<closeRange.lowerBound]).trimmingCharacters(in: .whitespaces)
                            if !before.isEmpty { mathLines.append(before) }
                            closed = true
                            i += 1
                            break
                        }
                        if !streamFinished && i == tailLines.count - 1 && curTrim == "$" {
                            i += 1
                            break
                        }
                        mathLines.append(cur)
                        i += 1
                    }
                }
                commit(
                    .math(id: nextId(), tex: mathLines.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines), display: true, isComplete: closed || streamFinished),
                    endLine: i
                )
                continue
            }

            // 4. Thematic break
            if isThematicBreak(trimmed) {
                i += 1
                commit(.thematicBreak(id: nextId(), isComplete: true), endLine: i)
                continue
            }

            // 5. Heading
            if let headingRange = line.range(of: #"^#{1,6}\s+"#, options: .regularExpression) {
                let level = line[headingRange].prefix(while: { $0 == "#" }).count
                let blockComplete = streamFinished || !isLastLine
                let rawText = String(line[headingRange.upperBound...]).trimmingCharacters(in: .whitespaces)
                let text = blockComplete ? rawText : healInlineMarkdown(rawText)
                let inlines = options.parseInlines ? parseInlineMarkdown(text) : nil
                i += 1
                commit(.heading(id: nextId(), level: level, text: text, inlines: inlines, isComplete: blockComplete), endLine: i)
                continue
            }

            // 6. Table
            if startsTable(tailLines, at: i, streamFinished: streamFinished) {
                let headers = splitTableRow(line).map { healInlineMarkdown($0) }
                let sepIsFull = isTableSeparator(tailLines[i + 1])
                let align = sepIsFull ? parseTableAlign(tailLines[i + 1]) : nil
                var rows: [[String]] = []
                i += 2
                if sepIsFull {
                    while i < tailLines.count && !tailLines[i].trimmingCharacters(in: .whitespaces).isEmpty && tailLines[i].contains("|") {
                        rows.append(splitTableRow(tailLines[i]).map { healInlineMarkdown($0) })
                        i += 1
                    }
                }
                let blockComplete = sepIsFull && isConfirmedBlockEnd(tailLines, endLine: i, streamFinished: streamFinished)
                commit(
                    .table(
                        id: nextId(),
                        headers: headers,
                        rows: rows,
                        align: align,
                        headerInlines: options.parseInlines ? headers.map { parseInlineMarkdown($0) } : nil,
                        rowInlines: options.parseInlines ? rows.map { $0.map { parseInlineMarkdown($0) } } : nil,
                        isComplete: blockComplete
                    ),
                    endLine: i
                )
                continue
            }

            // 7. Blockquote
            if trimmed.hasPrefix(">") {
                var quoteLines: [String] = []
                while i < tailLines.count && tailLines[i].trimmingCharacters(in: .whitespaces).hasPrefix(">") {
                    var q = tailLines[i].trimmingCharacters(in: .whitespaces)
                    q.removeFirst()
                    if q.hasPrefix(" ") { q.removeFirst() }
                    quoteLines.append(q)
                    i += 1
                }
                let blockComplete = isConfirmedBlockEnd(tailLines, endLine: i, streamFinished: streamFinished)
                let joined = quoteLines.joined(separator: "\n")
                let text = blockComplete ? joined : healInlineMarkdown(joined)
                commit(
                    .blockquote(id: nextId(), text: text, inlines: options.parseInlines ? parseInlineMarkdown(text) : nil, isComplete: blockComplete),
                    endLine: i
                )
                continue
            }

            // 8. List
            if let listStart = parseListItem(line) {
                let ordered = listStart.ordered
                var items: [String] = []
                var checked: [Bool?] = []
                var hasTask = false

                while i < tailLines.count {
                    if let item = parseListItem(tailLines[i]), item.ordered == ordered {
                        items.append(item.text)
                        checked.append(item.checked)
                        if item.checked != nil { hasTask = true }
                        i += 1
                        continue
                    }
                    if !items.isEmpty && isListContinuation(tailLines[i]) {
                        items[items.count - 1] += "\n" + tailLines[i].trimmingCharacters(in: .whitespaces)
                        i += 1
                        continue
                    }
                    break
                }

                let blockComplete = isConfirmedBlockEnd(tailLines, endLine: i, streamFinished: streamFinished)
                if !blockComplete && !items.isEmpty {
                    items[items.count - 1] = healInlineMarkdown(items[items.count - 1])
                }
                commit(
                    .list(
                        id: nextId(),
                        ordered: ordered,
                        items: items,
                        checked: hasTask ? checked : nil,
                        itemInlines: options.parseInlines ? items.map { parseInlineMarkdown($0) } : nil,
                        isComplete: blockComplete
                    ),
                    endLine: i
                )
                continue
            }

            // 9. Paragraph
            var paraLines: [String] = [line]
            i += 1
            while i < tailLines.count {
                let next = tailLines[i]
                let nextTrim = next.trimmingCharacters(in: .whitespaces)
                if nextTrim.isEmpty ||
                    nextTrim.hasPrefix("```") ||
                    nextTrim.hasPrefix("$$") ||
                    nextTrim.hasPrefix(thinkOpen) ||
                    nextTrim.hasPrefix(">") ||
                    isThematicBreak(nextTrim) ||
                    matches(next, #"^#{1,6}\s+"#) ||
                    parseListItem(next) != nil ||
                    startsTable(tailLines, at: i, streamFinished: streamFinished) {
                    break
                }
                paraLines.append(next)
                i += 1
            }
            let blockComplete = isConfirmedBlockEnd(tailLines, endLine: i, streamFinished: streamFinished)
            let rawPara = paraLines.joined(separator: "\n")
            let text = blockComplete ? rawPara : healInlineMarkdown(rawPara)
            commit(
                .paragraph(id: nextId(), text: text, inlines: options.parseInlines ? parseInlineMarkdown(text) : nil, isComplete: blockComplete),
                endLine: i
            )
        }

        if newlyFrozenCount > 0 {
            frozenBlocks.append(contentsOf: blocks[0..<newlyFrozenCount])
            if consumedLines >= tailLines.count {
                frozenCharOffset = normalized.count
            } else {
                var offset = frozenCharOffset
                for l in 0..<consumedLines {
                    offset += tailLines[l].count + 1
                }
                frozenCharOffset = min(offset, normalized.count)
            }
        }

        cachedBlocks = frozenBlocks + Array(blocks[newlyFrozenCount...])
        return getSnapshot()
    }
}
