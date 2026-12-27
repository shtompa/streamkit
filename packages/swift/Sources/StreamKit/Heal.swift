import Foundation

private func isASCIIWord(_ ch: Character?) -> Bool {
    guard let ch = ch, let ascii = ch.asciiValue else { return false }
    return (ascii >= 48 && ascii <= 57) || (ascii >= 65 && ascii <= 90) || (ascii >= 97 && ascii <= 122)
}

private func countRun(_ chars: [Character], from start: Int, target: Character) -> Int {
    var end = start
    while end < chars.count && chars[end] == target { end += 1 }
    return end - start
}

private func isLikelyMathOpener(_ chars: [Character], at pos: Int) -> Bool {
    guard pos + 1 < chars.count else { return false }
    let next = chars[pos + 1]
    if next.isWhitespace { return false }
    let rest = String(chars[(pos + 1)...])
    return rest.range(of: #"^\d+(?:[.,]\d+)*(?:$|[\s,.;:!?)/])"#, options: .regularExpression) == nil
}

private func toggleStack(_ stack: inout [String], marker: String) {
    if let idx = stack.lastIndex(of: marker) {
        stack.removeSubrange(idx...)
    } else {
        stack.append(marker)
    }
}

/// Safely heals incomplete inline Markdown syntax using a LIFO delimiter stack.
public func healInlineMarkdown(_ input: String) -> String {
    guard !input.isEmpty else { return input }

    // 1. Strip incomplete trailing image `![alt](url`
    var text = input.replacingOccurrences(
        of: #"!\[[^\]\n]*\]\([^)\n]*$"#,
        with: "",
        options: .regularExpression
    )
    // 2. Strip incomplete trailing link `[label](url` -> `label`
    text = text.replacingOccurrences(
        of: #"\[([^\]\n]+)\]\([^)\n]*$"#,
        with: "$1",
        options: .regularExpression
    )

    let chars = Array(text)
    var openCodeRun = 0
    var inMath = false
    var stack: [String] = []
    var i = 0

    while i < chars.count {
        let ch = chars[i]
        if ch == "\\" && i + 1 < chars.count {
            i += 2
            continue
        }

        if ch == "`" {
            let run = countRun(chars, from: i, target: "`")
            if openCodeRun == 0 {
                if !inMath { openCodeRun = run }
            } else if run == openCodeRun {
                openCodeRun = 0
            }
            i += run
            continue
        }

        if openCodeRun > 0 {
            i += 1
            continue
        }

        if ch == "$" {
            let run = countRun(chars, from: i, target: "$")
            if run == 1 {
                if inMath {
                    inMath = false
                    toggleStack(&stack, marker: "$")
                } else if isLikelyMathOpener(chars, at: i) {
                    inMath = true
                    stack.append("$")
                }
                i += 1
            } else {
                i += run
            }
            continue
        }

        if inMath {
            i += 1
            continue
        }

        if ch == "*" {
            let run = countRun(chars, from: i, target: "*")
            if run >= 3 {
                toggleStack(&stack, marker: "***")
                i += 3
            } else if run == 2 {
                toggleStack(&stack, marker: "**")
                i += 2
            } else {
                toggleStack(&stack, marker: "*")
                i += 1
            }
            continue
        }

        if ch == "_" {
            let run = countRun(chars, from: i, target: "_")
            let prev = i > 0 ? chars[i - 1] : nil
            let next = i + run < chars.count ? chars[i + run] : nil
            let canOpen = !isASCIIWord(prev)
            let canClose = !isASCIIWord(next)

            if run == 2 {
                if let idx = stack.lastIndex(of: "__"), canClose {
                    stack.removeSubrange(idx...)
                } else if !stack.contains("__") && canOpen {
                    stack.append("__")
                }
                i += 2
            } else if run == 1 {
                if let idx = stack.lastIndex(of: "_"), canClose {
                    stack.removeSubrange(idx...)
                } else if !stack.contains("_") && canOpen {
                    stack.append("_")
                }
                i += 1
            } else {
                i += run
            }
            continue
        }

        if ch == "~" && i + 1 < chars.count && chars[i + 1] == "~" {
            toggleStack(&stack, marker: "~~")
            i += 2
            continue
        }

        i += 1
    }

    var result = text
    if openCodeRun > 0 {
        result += String(repeating: "`", count: openCodeRun)
    }
    for marker in stack.reversed() {
        result += marker
    }
    return result
}
