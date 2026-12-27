enum TableAlign { left, center, right }

sealed class InlineNode {
  const InlineNode();
}

final class TextInline extends InlineNode {
  final String value;
  const TextInline(this.value);
}

final class StrongInline extends InlineNode {
  final List<InlineNode> children;
  const StrongInline(this.children);
}

final class EmphasisInline extends InlineNode {
  final List<InlineNode> children;
  const EmphasisInline(this.children);
}

final class StrikethroughInline extends InlineNode {
  final List<InlineNode> children;
  const StrikethroughInline(this.children);
}

final class CodeInline extends InlineNode {
  final String value;
  const CodeInline(this.value);
}

final class MathInline extends InlineNode {
  final String tex;
  const MathInline(this.tex);
}

final class LinkInline extends InlineNode {
  final String label;
  final String url;
  final List<InlineNode> children;
  const LinkInline({
    required this.label,
    required this.url,
    required this.children,
  });
}

final class ImageInline extends InlineNode {
  final String alt;
  final String url;
  const ImageInline({required this.alt, required this.url});
}

sealed class StreamBlock {
  final String id;
  final String type;
  final bool isComplete;

  const StreamBlock({
    required this.id,
    required this.type,
    required this.isComplete,
  });
}

final class HeadingBlock extends StreamBlock {
  final int level;
  final String text;
  final List<InlineNode>? inlines;

  const HeadingBlock({
    required super.id,
    required this.level,
    required this.text,
    this.inlines,
    required super.isComplete,
  }) : super(type: 'heading');
}

final class ParagraphBlock extends StreamBlock {
  final String text;
  final List<InlineNode>? inlines;

  const ParagraphBlock({
    required super.id,
    required this.text,
    this.inlines,
    required super.isComplete,
  }) : super(type: 'paragraph');
}

final class CodeBlock extends StreamBlock {
  final String language;
  final String code;

  const CodeBlock({
    required super.id,
    required this.language,
    required this.code,
    required super.isComplete,
  }) : super(type: 'code');
}

final class MathBlock extends StreamBlock {
  final String tex;
  final bool display;

  const MathBlock({
    required super.id,
    required this.tex,
    this.display = true,
    required super.isComplete,
  }) : super(type: 'math');
}

final class ListBlock extends StreamBlock {
  final bool ordered;
  final List<String> items;
  final List<bool?>? checked;
  final List<List<InlineNode>>? itemInlines;

  const ListBlock({
    required super.id,
    required this.ordered,
    required this.items,
    this.checked,
    this.itemInlines,
    required super.isComplete,
  }) : super(type: 'list');
}

final class BlockquoteBlock extends StreamBlock {
  final String text;
  final List<InlineNode>? inlines;

  const BlockquoteBlock({
    required super.id,
    required this.text,
    this.inlines,
    required super.isComplete,
  }) : super(type: 'blockquote');
}

final class TableBlock extends StreamBlock {
  final List<String> headers;
  final List<List<String>> rows;
  final List<TableAlign?>? align;
  final List<List<InlineNode>>? headerInlines;
  final List<List<List<InlineNode>>>? rowInlines;

  const TableBlock({
    required super.id,
    required this.headers,
    required this.rows,
    this.align,
    this.headerInlines,
    this.rowInlines,
    required super.isComplete,
  }) : super(type: 'table');
}

final class ThinkingBlock extends StreamBlock {
  final String text;

  const ThinkingBlock({
    required super.id,
    required this.text,
    required super.isComplete,
  }) : super(type: 'thinking');
}

final class ThematicBreakBlock extends StreamBlock {
  const ThematicBreakBlock({required super.id})
      : super(type: 'thematic_break', isComplete: true);
}

final class StreamSnapshot {
  final List<StreamBlock> blocks;
  final String raw;
  final bool isComplete;
  final int frozenCount;

  const StreamSnapshot({
    required this.blocks,
    required this.raw,
    required this.isComplete,
    required this.frozenCount,
  });
}

final class StreamParserOptions {
  final bool parseInlines;
  const StreamParserOptions({this.parseInlines = false});
}
