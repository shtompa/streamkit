package com.shtompa.streamkit

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertSame
import kotlin.test.assertTrue

class StreamParserTest {
    @Test
    fun basicHeadingAndParagraphHealing() {
        val parser = StreamParser()
        parser.push("# Hel")
        parser.push("lo\n\nThis is a ")
        val snap = parser.push("streaming **bold")

        assertEquals(listOf("heading", "paragraph"), snap.blocks.map { it.type })
        val last = snap.blocks.last() as StreamBlock.Paragraph
        assertEquals("This is a streaming **bold**", last.text)
        assertEquals(false, last.isComplete)
    }

    @Test
    fun tableSurvivesSingleNewlineAndParsesAlignmentAndCodePipes() {
        val parser = StreamParser()
        val s1 = parser.push("| Expr | Desc |\n| :--- | ---: |\n| `a | b` | x \\| y |\n")
        assertEquals(0, s1.frozenCount)

        val s2 = parser.push("| `c | d` | ok |\n")
        assertEquals(1, s2.blocks.size)
        val table = s2.blocks[0] as StreamBlock.Table
        assertEquals(listOf(TableAlign.LEFT, TableAlign.RIGHT), table.align)
        assertEquals(2, table.rows.size)
        assertEquals(listOf("`a | b`", "x | y"), table.rows[0])
    }

    @Test
    fun taskListAndIndentedContinuations() {
        val parser = StreamParser()
        val snap = parser.push("- [x] Done\n  details\n- [ ] Todo")
        val list = snap.blocks.single() as StreamBlock.ListBlock
        assertEquals(listOf("Done\ndetails", "Todo"), list.items)
        assertEquals(listOf(true, false), list.checked)
    }

    @Test
    fun nestedEmphasisAndIntrawordUnderscores() {
        assertEquals("Mix *italic **bold***", healInlineMarkdown("Mix *italic **bold"))
        assertEquals("Keep foo_bar_baz and _ital_", healInlineMarkdown("Keep foo_bar_baz and _ital"))
        assertEquals("Cost \$100 and \$x + y\$", healInlineMarkdown("Cost \$100 and \$x + y"))
        assertEquals(
            listOf(
                InlineNode.Strong(
                    listOf(
                        InlineNode.Text("bold "),
                        InlineNode.Emphasis(listOf(InlineNode.Text("ital"))),
                    ),
                ),
            ),
            parseInlineMarkdown("**bold *ital***"),
        )
    }

    @Test
    fun frozenBlocksRetainObjectReferences() {
        val parser = StreamParser()
        val s1 = parser.push("# Title\n\nFirst para\n\n")
        assertEquals(2, s1.frozenCount)
        val headingRef = s1.blocks[0]
        val paraRef = s1.blocks[1]

        val s2 = parser.push("Second streaming")
        assertSame(headingRef, s2.blocks[0])
        assertSame(paraRef, s2.blocks[1])

        val done = parser.finish()
        assertTrue(done.isComplete)
        assertEquals(done.blocks.size, done.frozenCount)
    }
}
