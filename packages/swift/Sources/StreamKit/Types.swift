import Foundation

public enum TableAlign: String, Equatable, Sendable {
    case left
    case center
    case right
}

public indirect enum InlineNode: Equatable, Sendable {
    case text(String)
    case strong([InlineNode])
    case emphasis([InlineNode])
    case strikethrough([InlineNode])
    case code(String)
    case math(String)
    case link(label: String, url: String, children: [InlineNode])
    case image(alt: String, url: String)
}

public enum StreamBlock: Identifiable, Equatable, Sendable {
    case heading(id: String, level: Int, text: String, inlines: [InlineNode]?, isComplete: Bool)
    case paragraph(id: String, text: String, inlines: [InlineNode]?, isComplete: Bool)
    case code(id: String, language: String, code: String, isComplete: Bool)
    case math(id: String, tex: String, display: Bool, isComplete: Bool)
    case list(id: String, ordered: Bool, items: [String], checked: [Bool?]?, itemInlines: [[InlineNode]]?, isComplete: Bool)
    case blockquote(id: String, text: String, inlines: [InlineNode]?, isComplete: Bool)
    case table(id: String, headers: [String], rows: [[String]], align: [TableAlign?]?, headerInlines: [[InlineNode]]?, rowInlines: [[[InlineNode]]]?, isComplete: Bool)
    case thinking(id: String, text: String, isComplete: Bool)
    case thematicBreak(id: String, isComplete: Bool)

    public var id: String {
        switch self {
        case .heading(let id, _, _, _, _),
             .paragraph(let id, _, _, _),
             .code(let id, _, _, _),
             .math(let id, _, _, _),
             .list(let id, _, _, _, _, _),
             .blockquote(let id, _, _, _),
             .table(let id, _, _, _, _, _, _),
             .thinking(let id, _, _),
             .thematicBreak(let id, _):
            return id
        }
    }

    public var typeName: String {
        switch self {
        case .heading: return "heading"
        case .paragraph: return "paragraph"
        case .code: return "code"
        case .math: return "math"
        case .list: return "list"
        case .blockquote: return "blockquote"
        case .table: return "table"
        case .thinking: return "thinking"
        case .thematicBreak: return "thematic_break"
        }
    }

    public var isComplete: Bool {
        switch self {
        case .heading(_, _, _, _, let c),
             .paragraph(_, _, _, let c),
             .code(_, _, _, let c),
             .math(_, _, _, let c),
             .list(_, _, _, _, _, let c),
             .blockquote(_, _, _, let c),
             .table(_, _, _, _, _, _, let c),
             .thinking(_, _, let c),
             .thematicBreak(_, let c):
            return c
        }
    }
}

public struct StreamSnapshot: Equatable, Sendable {
    public let blocks: [StreamBlock]
    public let raw: String
    public let isComplete: Bool
    public let frozenCount: Int

    public init(blocks: [StreamBlock], raw: String, isComplete: Bool, frozenCount: Int) {
        self.blocks = blocks
        self.raw = raw
        self.isComplete = isComplete
        self.frozenCount = frozenCount
    }
}

public struct StreamParserOptions: Equatable, Sendable {
    public var parseInlines: Bool

    public init(parseInlines: Bool = false) {
        self.parseInlines = parseInlines
    }
}
