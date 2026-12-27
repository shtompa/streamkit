import Foundation

private func isWordChar(_ ch: Character?) -> Bool {
    guard let ch = ch, let ascii = ch.asciiValue else { return false }
    return (ascii >= 48 && ascii <= 57) || (ascii >= 65 && ascii <= 90) || (ascii >= 97 && ascii <= 122)
}

private func isInlineMathOpener(_ chars: [Character], at pos: Int) -> Bool {
    guard pos + 1 < chars.count else { return false }
    let next = chars[pos + 1]
    if next.isWhitespace { return false }
    let rest = String(chars[(pos + 1)...])
    return rest.range(of: #"^\d+(?:[.,]\d+)*(?:$|[\s,.;:!?)/])"#, options: .regularExpression) == nil
}

private func pushText(_ nodes: inout [InlineNode], _ value: String) {
    guard !value.isEmpty else { return }
    if case .text(let prev) = nodes.last {
        nodes[nodes.count - 1] = .text(prev + value)
    } else {
        nodes.append(.text(value))
    }
}

private func findClosingBackticks(_ chars: [Character], from: Int, len: Int) -> Int? {
    var i = from
    while i < chars.count {
        if chars[i] == "\\" {
            i += 2
            continue
        }
        if chars[i] == "`" {
            var run = 0
            while i + run < chars.count && chars[i + run] == "`" { run += 1 }
            if run == len { return i }
            i += run
            continue
        }
        i += 1
    }
    return nil
}

private func findClosingDelimiter(_ chars: [Character], from: Int, open: Character, close: Character) -> Int? {
    var depth = 1
    var i = from
    while i < chars.count {
        if chars[i] == "\\" {
            i += 2
            continue
        }
        if chars[i] == open {
            depth += 1
        } else if chars[i] == close {
            depth -= 1
            if depth == 0 { return i }
        }
        i += 1
    }
    return nil
}

private func findClosingDouble(_ chars: [Character], from: Int, target: Character, intrawordGuard: Bool) -> Int? {
    var openSingle = false
    var i = from
    while i < chars.count {
        if chars[i] == "\\" {
            i += 2
            continue
        }
        if chars[i] == "`" {
            var run = 0
            while i + run < chars.count && chars[i + run] == "`" { run += 1 }
            if let close = findClosingBackticks(chars, from: i + run, len: run) {
                i = close + run
            } else {
                i += run
            }
            continue
        }
        if chars[i] == target {
            var run = 0
            while i + run < chars.count && chars[i + run] == target { run += 1 }
            if run >= 2 {
                let next = i + run < chars.count ? chars[i + run] : nil
                if !intrawordGuard || !isWordChar(next) {
                    return (run >= 3 && openSingle) ? i + run - 2 : i
                }
            } else if run == 1 {
                let prev = i > 0 ? chars[i - 1] : nil
                let next = i + 1 < chars.count ? chars[i + 1] : nil
                let valid = !intrawordGuard ||
                    (!isWordChar(prev) && !openSingle) ||
                    (!isWordChar(next) && openSingle)
                if valid { openSingle.toggle() }
            }
            i += run
            continue
        }
        i += 1
    }
    return nil
}

private func findClosingSingle(_ chars: [Character], from: Int, target: Character, intrawordGuard: Bool) -> Int? {
    var i = from
    while i < chars.count {
        if chars[i] == "\\" {
            i += 2
            continue
        }
        if chars[i] == "`" {
            var run = 0
            while i + run < chars.count && chars[i + run] == "`" { run += 1 }
            if let close = findClosingBackticks(chars, from: i + run, len: run) {
                i = close + run
            } else {
                i += run
            }
            continue
        }
        if chars[i] == target {
            var run = 0
            while i + run < chars.count && chars[i + run] == target { run += 1 }
            let next = i + 1 < chars.count ? chars[i + 1] : nil
            if run == 1 && (!intrawordGuard || !isWordChar(next)) {
                return i
            }
            i += run
            continue
        }
        i += 1
    }
    return nil
}

/// Parses (already-healed) inline Markdown into a lightweight [InlineNode] AST.
public func parseInlineMarkdown(_ input: String) -> [InlineNode] {
    let chars = Array(input)
    var nodes: [InlineNode] = []
    var i = 0

    while i < chars.count {
        let ch = chars[i]

        if ch == "\\" && i + 1 < chars.count {
            pushText(&nodes, String(chars[i + 1]))
            i += 2
            continue
        }

        if ch == "`" {
            var run = 0
            while i + run < chars.count && chars[i + run] == "`" { run += 1 }
            if let close = findClosingBackticks(chars, from: i + run, len: run) {
                var code = String(chars[(i + run)..<close])
                if code.count >= 2 && code.hasPrefix(" ") && code.hasSuffix(" ") && !code.trimmingCharacters(in: .whitespaces).isEmpty {
                    code = String(code.dropFirst().dropLast())
                }
                nodes.append(.code(code))
                i = close + run
                continue
            }
            pushText(&nodes, String(chars[i..<(i + run)]))
            i += run
            continue
        }

        if ch == "$" && (i + 1 >= chars.count || chars[i + 1] != "$") && isInlineMathOpener(chars, at: i) {
            var j = i + 1
            var close: Int?
            while j < chars.count {
                if chars[j] == "\\" {
                    j += 2
                    continue
                }
                if chars[j] == "$" {
                    close = j
                    break
                }
                j += 1
            }
            if let close = close, close > i + 1 {
                nodes.append(.math(String(chars[(i + 1)..<close])))
                i = close + 1
                continue
            }
        }

        if ch == "!" && i + 1 < chars.count && chars[i + 1] == "[" {
            if let altEnd = findClosingDelimiter(chars, from: i + 2, open: "[", close: "]"),
               altEnd + 1 < chars.count, chars[altEnd + 1] == "(",
               let urlEnd = findClosingDelimiter(chars, from: altEnd + 2, open: "(", close: ")") {
                let alt = String(chars[(i + 2)..<altEnd])
                let url = String(chars[(altEnd + 2)..<urlEnd]).trimmingCharacters(in: .whitespaces)
                nodes.append(.image(alt: alt, url: url))
                i = urlEnd + 1
                continue
            }
        }

        if ch == "[" {
            if let labelEnd = findClosingDelimiter(chars, from: i + 1, open: "[", close: "]"),
               labelEnd + 1 < chars.count, chars[labelEnd + 1] == "(",
               let urlEnd = findClosingDelimiter(chars, from: labelEnd + 2, open: "(", close: ")") {
                let label = String(chars[(i + 1)..<labelEnd])
                let url = String(chars[(labelEnd + 2)..<urlEnd]).trimmingCharacters(in: .whitespaces)
                nodes.append(.link(label: label, url: url, children: parseInlineMarkdown(label)))
                i = urlEnd + 1
                continue
            }
        }

        if i + 2 < chars.count && chars[i] == "*" && chars[i + 1] == "*" && chars[i + 2] == "*" {
            let rest = String(chars[(i + 3)...])
            if let range = rest.range(of: "***") {
                let inner = String(rest[..<range.lowerBound])
                nodes.append(.strong([.emphasis(parseInlineMarkdown(inner))]))
                i += 3 + inner.count + 3
                continue
            }
        }

        if i + 1 < chars.count && chars[i] == "*" && chars[i + 1] == "*" {
            if let close = findClosingDouble(chars, from: i + 2, target: "*", intrawordGuard: false) {
                nodes.append(.strong(parseInlineMarkdown(String(chars[(i + 2)..<close]))))
                i = close + 2
                continue
            }
        }

        let prev = i > 0 ? chars[i - 1] : nil
        if i + 1 < chars.count && chars[i] == "_" && chars[i + 1] == "_" && !isWordChar(prev) {
            if let close = findClosingDouble(chars, from: i + 2, target: "_", intrawordGuard: true) {
                nodes.append(.strong(parseInlineMarkdown(String(chars[(i + 2)..<close]))))
                i = close + 2
                continue
            }
        }

        if i + 1 < chars.count && chars[i] == "~" && chars[i + 1] == "~" {
            if let close = findClosingDouble(chars, from: i + 2, target: "~", intrawordGuard: false) {
                nodes.append(.strikethrough(parseInlineMarkdown(String(chars[(i + 2)..<close]))))
                i = close + 2
                continue
            }
        }

        if ch == "*" {
            if let close = findClosingSingle(chars, from: i + 1, target: "*", intrawordGuard: false) {
                nodes.append(.emphasis(parseInlineMarkdown(String(chars[(i + 1)..<close]))))
                i = close + 1
                continue
            }
        }

        if ch == "_" && !isWordChar(prev) {
            if let close = findClosingSingle(chars, from: i + 1, target: "_", intrawordGuard: true) {
                nodes.append(.emphasis(parseInlineMarkdown(String(chars[(i + 1)..<close]))))
                i = close + 1
                continue
            }
        }

        pushText(&nodes, String(ch))
        i += 1
    }

    return nodes
}
