import Foundation
import XCTest
@testable import StreamKit

final class StreamKitTests: XCTestCase {
    private func loadGoldenFixtures() throws -> [[String: Any]] {
        let testFile = URL(fileURLWithPath: #filePath)
        let repoRoot = testFile
            .deletingLastPathComponent() // StreamKitTests
            .deletingLastPathComponent() // Tests
            .deletingLastPathComponent() // swift
            .deletingLastPathComponent() // packages
            .deletingLastPathComponent() // streamkit
        let fixturesURL = repoRoot.appendingPathComponent("fixtures/streaming-cases.json")
        let data = try Data(contentsOf: fixturesURL)
        return try JSONSerialization.jsonObject(with: data) as! [[String: Any]]
    }

    func testAllGoldenFixtures() throws {
        let fixtures = try loadGoldenFixtures()
        XCTAssertGreaterThanOrEqual(fixtures.count, 21)

        for tc in fixtures {
            let name = tc["name"] as! String
            let chunks = tc["chunks"] as! [String]
            let expectedTypes = tc["expectedBlockTypes"] as! [String]
            let expectedLast = tc["expectedLastBlock"] as! [String: Any]

            let parser = StreamParser()
            var snap = parser.getSnapshot()
            for chunk in chunks {
                snap = parser.push(chunk)
            }

            XCTAssertEqual(snap.blocks.map(\.typeName), expectedTypes, "Block types mismatch for \(name)")
            guard let last = snap.blocks.last else {
                XCTFail("No blocks emitted for \(name)")
                continue
            }

            if let isComplete = expectedLast["isComplete"] as? Bool {
                XCTAssertEqual(last.isComplete, isComplete, "isComplete mismatch for \(name)")
            }

            switch last {
            case .heading(_, let level, let text, _, _):
                if let exp = expectedLast["level"] as? Int { XCTAssertEqual(level, exp, name) }
                if let exp = expectedLast["text"] as? String { XCTAssertEqual(text, exp, name) }
            case .paragraph(_, let text, _, _):
                if let exp = expectedLast["text"] as? String { XCTAssertEqual(text, exp, name) }
            case .code(_, let language, let code, _):
                if let exp = expectedLast["language"] as? String { XCTAssertEqual(language, exp, name) }
                if let exp = expectedLast["code"] as? String { XCTAssertEqual(code, exp, name) }
            case .math(_, let tex, let display, _):
                if let exp = expectedLast["tex"] as? String { XCTAssertEqual(tex, exp, name) }
                if let exp = expectedLast["display"] as? Bool { XCTAssertEqual(display, exp, name) }
            case .list(_, let ordered, let items, let checked, _, _):
                if let exp = expectedLast["ordered"] as? Bool { XCTAssertEqual(ordered, exp, name) }
                if let exp = expectedLast["items"] as? [String] { XCTAssertEqual(items, exp, name) }
                if let exp = expectedLast["checked"] as? [Bool] {
                    XCTAssertEqual(checked, exp.map { Optional($0) }, name)
                }
            case .blockquote(_, let text, _, _):
                if let exp = expectedLast["text"] as? String { XCTAssertEqual(text, exp, name) }
            case .table(_, let headers, let rows, let align, _, _, _):
                if let exp = expectedLast["headers"] as? [String] { XCTAssertEqual(headers, exp, name) }
                if let exp = expectedLast["rows"] as? [[String]] { XCTAssertEqual(rows, exp, name) }
                if let exp = expectedLast["align"] as? [Any] {
                    let mapped: [TableAlign?] = exp.map { val in
                        guard let str = val as? String else { return nil }
                        return TableAlign(rawValue: str)
                    }
                    XCTAssertEqual(align, mapped, name)
                }
            case .thinking(_, let text, _):
                if let exp = expectedLast["text"] as? String { XCTAssertEqual(text, exp, name) }
            case .thematicBreak:
                break
            }
        }
    }

    func testNestedEmphasisAndFreezing() {
        XCTAssertEqual(
            parseInlineMarkdown("**bold *ital***"),
            [.strong([.text("bold "), .emphasis([.text("ital")])])]
        )
        XCTAssertEqual(healInlineMarkdown("Keep foo_bar_baz and _ital"), "Keep foo_bar_baz and _ital_")

        let parser = StreamParser()
        let s1 = parser.push("# Title\n\nFirst para\n\n")
        XCTAssertEqual(s1.frozenCount, 2)
        let s2 = parser.push("Second streaming")
        XCTAssertEqual(s2.frozenCount, 2)
        XCTAssertEqual(s2.blocks[0], s1.blocks[0])
        XCTAssertEqual(s2.blocks[1], s1.blocks[1])

        let done = parser.finish()
        XCTAssertTrue(done.isComplete)
        XCTAssertEqual(done.frozenCount, done.blocks.count)
    }
}
