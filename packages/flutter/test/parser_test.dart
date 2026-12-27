import 'package:test/test.dart';
import 'package:streamkit_flutter/streamkit_flutter.dart';

void main() {
  test('basic heading and paragraph healing', () {
    final parser = StreamParser();
    parser.push('# Hel');
    parser.push('lo\n\nThis is a ');
    final snap = parser.push('streaming **bold');

    expect(snap.blocks.map((b) => b.type).toList(), ['heading', 'paragraph']);
    final last = snap.blocks.last as ParagraphBlock;
    expect(last.text, 'This is a streaming **bold**');
    expect(last.isComplete, isFalse);
  });

  test('table survives single newline and parses alignment and code pipes', () {
    final parser = StreamParser();
    final s1 = parser.push('| Expr | Desc |\n| :--- | ---: |\n| `a | b` | x \\| y |\n');
    expect(s1.frozenCount, 0);

    final s2 = parser.push('| `c | d` | ok |\n');
    expect(s2.blocks.length, 1);
    final table = s2.blocks.first as TableBlock;
    expect(table.align, [TableAlign.left, TableAlign.right]);
    expect(table.rows.length, 2);
    expect(table.rows.first, ['`a | b`', 'x | y']);
  });

  test('task list and indented continuations', () {
    final parser = StreamParser();
    final snap = parser.push('- [x] Done\n  details\n- [ ] Todo');
    final list = snap.blocks.single as ListBlock;
    expect(list.items, ['Done\ndetails', 'Todo']);
    expect(list.checked, [true, false]);
  });

  test('frozen blocks retain object references across pushes', () {
    final parser = StreamParser();
    final s1 = parser.push('# Title\n\nFirst para\n\n');
    expect(s1.frozenCount, 2);
    final s2 = parser.push('Second streaming');
    expect(identical(s2.blocks[0], s1.blocks[0]), isTrue);
    expect(identical(s2.blocks[1], s1.blocks[1]), isTrue);

    final done = parser.finish();
    expect(done.isComplete, isTrue);
    expect(done.frozenCount, done.blocks.length);
  });
}
