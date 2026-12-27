package com.shtompa.streamkit

/**
 * Lightweight inline AST node matching spec/schema.md v0.2.0.
 */
sealed interface InlineNode {
    data class Text(val value: String) : InlineNode
    data class Strong(val children: List<InlineNode>) : InlineNode
    data class Emphasis(val children: List<InlineNode>) : InlineNode
    data class Strikethrough(val children: List<InlineNode>) : InlineNode
    data class Code(val value: String) : InlineNode
    data class Math(val tex: String) : InlineNode
    data class Link(val label: String, val url: String, val children: List<InlineNode>) : InlineNode
    data class Image(val alt: String, val url: String) : InlineNode
}

enum class TableAlign { LEFT, CENTER, RIGHT }

/**
 * Canonical streaming block AST matching spec/schema.md v0.2.0.
 * All concrete subtypes are immutable data classes safe to key in Compose LazyColumn.
 */
sealed interface StreamBlock {
    val id: String
    val type: String
    val isComplete: Boolean

    data class Heading(
        override val id: String,
        val level: Int,
        val text: String,
        val inlines: List<InlineNode>? = null,
        override val isComplete: Boolean,
    ) : StreamBlock {
        override val type: String = "heading"
    }

    data class Paragraph(
        override val id: String,
        val text: String,
        val inlines: List<InlineNode>? = null,
        override val isComplete: Boolean,
    ) : StreamBlock {
        override val type: String = "paragraph"
    }

    data class Code(
        override val id: String,
        val language: String,
        val code: String,
        override val isComplete: Boolean,
    ) : StreamBlock {
        override val type: String = "code"
    }

    data class Math(
        override val id: String,
        val tex: String,
        val display: Boolean = true,
        override val isComplete: Boolean,
    ) : StreamBlock {
        override val type: String = "math"
    }

    data class ListBlock(
        override val id: String,
        val ordered: Boolean,
        val items: List<String>,
        val checked: List<Boolean?>? = null,
        val itemInlines: List<List<InlineNode>>? = null,
        override val isComplete: Boolean,
    ) : StreamBlock {
        override val type: String = "list"
    }

    data class Blockquote(
        override val id: String,
        val text: String,
        val inlines: List<InlineNode>? = null,
        override val isComplete: Boolean,
    ) : StreamBlock {
        override val type: String = "blockquote"
    }

    data class Table(
        override val id: String,
        val headers: List<String>,
        val rows: List<List<String>>,
        val align: List<TableAlign?>? = null,
        val headerInlines: List<List<InlineNode>>? = null,
        val rowInlines: List<List<List<InlineNode>>>? = null,
        override val isComplete: Boolean,
    ) : StreamBlock {
        override val type: String = "table"
    }

    data class Thinking(
        override val id: String,
        val text: String,
        override val isComplete: Boolean,
    ) : StreamBlock {
        override val type: String = "thinking"
    }

    data class ThematicBreak(
        override val id: String,
        override val isComplete: Boolean = true,
    ) : StreamBlock {
        override val type: String = "thematic_break"
    }
}

data class StreamSnapshot(
    val blocks: List<StreamBlock>,
    val raw: String,
    val isComplete: Boolean,
    val frozenCount: Int,
)

data class StreamParserOptions(
    val parseInlines: Boolean = false,
)
