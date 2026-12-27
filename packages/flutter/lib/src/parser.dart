import 'heal.dart';
import 'inline.dart';
import 'types.dart';

const _thinkOpen = '<think>';
const _thinkClose = '</think>';

final _thematicBreakRegex = RegExp(r'^(?:---+|\*\*\*+|___+)$');
final _tableSepRegex = RegExp(r'^\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?$');
final _partialTableSepRegex = RegExp(r'^\|(?:\s*:?-*:?\s*\|?)+$');
final _fenceRegex = RegExp(r'^(`{3,})(.*)$');
final _headingRegex = RegExp(r'^(#{1,6})\s+(.*)$');
final _unorderedListRegex = RegExp(r'^\s*[-*+]\s+(.*)$');
final _orderedListRegex = RegExp(r'^\s*\d+[.)]\s+(.*)$');
final _taskPrefixRegex = RegExp(r'^\[([ xX])\]\s+(.*)$');
final _listContinuationRegex = RegExp(r'^(?: {2,}|\t+)\S');
final _onlyBackticksRegex = RegExp(r'^`+$');

class _ParsedListItem {
  final bool ordered;
  final String text;
  final bool? checked;
  const _ParsedListItem(this.ordered, this.text, this.checked);
}

bool _isTableSeparator(String line) {
  final t = line.trim();
  return t.contains('-') && _tableSepRegex.hasMatch(t);
}

bool _isPartialTableSeparator(String line) {
  final t = line.trim();
  return t.startsWith('|') && t.contains('-') && _partialTableSepRegex.hasMatch(t);
}

List<String> _splitTableRow(String line) {
  final trimmed = line.trim();
  final start = trimmed.startsWith('|') ? 1 : 0;
  final end = (trimmed.endsWith('|') && !trimmed.endsWith(r'\|'))
      ? trimmed.length - 1
      : trimmed.length;
  final slice = trimmed.substring(start, end < start ? start : end);

  final cells = <String>[];
  final current = StringBuffer();
  var openCodeRun = 0;
  var i = 0;

  while (i < slice.length) {
    final ch = slice[i];
    if (ch == r'\' && i + 1 < slice.length) {
      if (slice[i + 1] == '|') {
        current.write('|');
        i += 2;
        continue;
      }
      current.write(ch);
      current.write(slice[i + 1]);
      i += 2;
      continue;
    }
    if (ch == '`') {
      var run = 0;
      while (i + run < slice.length && slice[i + run] == '`') run++;
      if (openCodeRun == 0) {
        openCodeRun = run;
      } else if (run == openCodeRun) {
        openCodeRun = 0;
      }
      current.write('`' * run);
      i += run;
      continue;
    }
    if (ch == '|' && openCodeRun == 0) {
      cells.add(current.toString().trim());
      current.clear();
      i++;
      continue;
    }
    current.write(ch);
    i++;
  }
  cells.add(current.toString().trim());
  return cells;
}

List<TableAlign?> _parseTableAlign(String separatorLine) =>
    _splitTableRow(separatorLine).map((cell) {
      final left = cell.startsWith(':');
      final right = cell.endsWith(':');
      if (left && right) return TableAlign.center;
      if (left) return TableAlign.left;
      if (right) return TableAlign.right;
      return null;
    }).toList();

_ParsedListItem? _parseListItem(String line) {
  final u = _unorderedListRegex.firstMatch(line);
  if (u != null) {
    final body = u.group(1) ?? '';
    final task = _taskPrefixRegex.firstMatch(body);
    if (task != null) {
      return _ParsedListItem(
        false,
        task.group(2) ?? '',
        task.group(1)?.toLowerCase() == 'x',
      );
    }
    return _ParsedListItem(false, body, null);
  }
  final o = _orderedListRegex.firstMatch(line);
  if (o != null) {
    return _ParsedListItem(true, o.group(1) ?? '', null);
  }
  return null;
}

bool _isThinkOpenPrefix(String trimmed) =>
    trimmed.isNotEmpty &&
    trimmed.length < _thinkOpen.length &&
    _thinkOpen.startsWith(trimmed);

bool _startsTable(List<String> lines, int index, bool streamFinished) {
  final line = lines[index];
  if (!line.contains('|') || index + 1 >= lines.length) return false;
  final next = lines[index + 1];
  if (_isTableSeparator(next)) return true;
  return !streamFinished &&
      index + 1 == lines.length - 1 &&
      _isPartialTableSeparator(next);
}

bool _isConfirmedBlockEnd(List<String> lines, int endLine, bool streamFinished) {
  if (streamFinished) return true;
  if (endLine >= lines.length) return false;
  if (endLine == lines.length - 1 && lines[endLine].isEmpty) return false;
  return true;
}

/// Stateful, incremental streaming partial-Markdown parser matching `@streamkit/core` v0.2.0.
class StreamParser {
  final StreamParserOptions options;
  String _raw = '';
  String _normalized = '';
  bool _isComplete = false;
  final List<StreamBlock> _frozenBlocks = [];
  int _frozenCharOffset = 0;
  List<StreamBlock> _cachedBlocks = const [];

  StreamParser([this.options = const StreamParserOptions()]);

  StreamSnapshot getSnapshot() => StreamSnapshot(
        blocks: _cachedBlocks,
        raw: _raw,
        isComplete: _isComplete,
        frozenCount: _frozenBlocks.length,
      );

  StreamSnapshot push(String chunk) {
    if (chunk.isEmpty) return getSnapshot();
    _isComplete = false;
    _raw += chunk;
    final normChunk = chunk.replaceAll('\r\n', '\n');
    if (_normalized.endsWith('\r') && normChunk.startsWith('\n')) {
      _normalized = _normalized.substring(0, _normalized.length - 1) + normChunk;
    } else {
      _normalized += normChunk;
    }
    return _advance(false);
  }

  StreamSnapshot finish() {
    _isComplete = true;
    return _advance(true);
  }

  void reset() {
    _raw = '';
    _normalized = '';
    _isComplete = false;
    _frozenBlocks.clear();
    _frozenCharOffset = 0;
    _cachedBlocks = const [];
  }

  StreamSnapshot _advance(bool streamFinished) {
    final tail = _normalized.substring(_frozenCharOffset);
    final tailLines = tail.isEmpty ? <String>[] : tail.split('\n');

    final blocks = <StreamBlock>[];
    var newlyFrozenCount = 0;
    var consumedLines = 0;
    var canStillFreeze = true;
    var i = 0;

    void commit(StreamBlock block, int endLine) {
      blocks.add(block);
      if (canStillFreeze &&
          block.isComplete &&
          (streamFinished || endLine < tailLines.length)) {
        newlyFrozenCount++;
        consumedLines = endLine;
      } else {
        canStillFreeze = false;
      }
    }

    String nextId() => 'block-${_frozenBlocks.length + blocks.length}';

    while (i < tailLines.length) {
      final line = tailLines[i];
      final trimmed = line.trim();

      if (trimmed.isEmpty) {
        i++;
        if (canStillFreeze) consumedLines = i;
        continue;
      }

      final isLastLine = i == tailLines.length - 1;
      if (!streamFinished && isLastLine && _isThinkOpenPrefix(trimmed)) {
        break;
      }

      if (trimmed.startsWith(_thinkOpen)) {
        final firstRest =
            line.substring(line.indexOf(_thinkOpen) + _thinkOpen.length);
        final thinkLines = <String>[];
        var closed = false;

        if (firstRest.contains(_thinkClose)) {
          final body = firstRest.substring(0, firstRest.indexOf(_thinkClose)).trim();
          if (body.isNotEmpty) thinkLines.add(body);
          closed = true;
          i++;
        } else {
          if (firstRest.trim().isNotEmpty) thinkLines.add(firstRest.trimLeft());
          i++;
          while (i < tailLines.length) {
            final cur = tailLines[i];
            final closeIdx = cur.indexOf(_thinkClose);
            if (closeIdx != -1) {
              final before = cur.substring(0, closeIdx).trimRight();
              if (before.isNotEmpty) thinkLines.add(before);
              closed = true;
              i++;
              break;
            }
            thinkLines.add(cur);
            i++;
          }
        }
        commit(
          ThinkingBlock(
            id: nextId(),
            text: thinkLines.join('\n').trim(),
            isComplete: closed || streamFinished,
          ),
          i,
        );
        continue;
      }

      final fence = _fenceRegex.firstMatch(trimmed);
      if (fence != null) {
        final fenceLen = fence.group(1)!.length;
        final language = (fence.group(2) ?? '').trim();
        final codeLines = <String>[];
        var closed = false;
        i++;

        while (i < tailLines.length) {
          final cur = tailLines[i];
          final curTrim = cur.trim();
          if (curTrim.length >= fenceLen && _onlyBackticksRegex.hasMatch(curTrim)) {
            closed = true;
            i++;
            break;
          }
          if (!streamFinished &&
              i == tailLines.length - 1 &&
              curTrim.isNotEmpty &&
              curTrim.length < fenceLen &&
              _onlyBackticksRegex.hasMatch(curTrim)) {
            i++;
            break;
          }
          codeLines.add(cur);
          i++;
        }
        commit(
          CodeBlock(
            id: nextId(),
            language: language,
            code: codeLines.join('\n'),
            isComplete: closed || streamFinished,
          ),
          i,
        );
        continue;
      }

      if (trimmed.startsWith(r'$$')) {
        final afterOpen = trimmed.substring(2).trim();
        final mathLines = <String>[];
        var closed = false;

        if (afterOpen.endsWith(r'$$') && afterOpen.length >= 2) {
          final inner = afterOpen.substring(0, afterOpen.length - 2).trim();
          if (inner.isNotEmpty) mathLines.add(inner);
          closed = true;
          i++;
        } else {
          if (afterOpen.isNotEmpty) mathLines.add(afterOpen);
          i++;
          while (i < tailLines.length) {
            final cur = tailLines[i];
            final curTrim = cur.trim();
            final closeIdx = curTrim.indexOf(r'$$');
            if (closeIdx != -1) {
              final before = curTrim.substring(0, closeIdx).trim();
              if (before.isNotEmpty) mathLines.add(before);
              closed = true;
              i++;
              break;
            }
            if (!streamFinished && i == tailLines.length - 1 && curTrim == r'$') {
              i++;
              break;
            }
            mathLines.add(cur);
            i++;
          }
        }
        commit(
          MathBlock(
            id: nextId(),
            tex: mathLines.join('\n').trim(),
            isComplete: closed || streamFinished,
          ),
          i,
        );
        continue;
      }

      if (_thematicBreakRegex.hasMatch(trimmed)) {
        i++;
        commit(ThematicBreakBlock(id: nextId()), i);
        continue;
      }

      final heading = _headingRegex.firstMatch(line);
      if (heading != null) {
        final blockComplete = streamFinished || !isLastLine;
        final rawText = (heading.group(2) ?? '').trim();
        final text = blockComplete ? rawText : healInlineMarkdown(rawText);
        i++;
        commit(
          HeadingBlock(
            id: nextId(),
            level: heading.group(1)!.length,
            text: text,
            inlines: options.parseInlines ? parseInlineMarkdown(text) : null,
            isComplete: blockComplete,
          ),
          i,
        );
        continue;
      }

      if (_startsTable(tailLines, i, streamFinished)) {
        final headers = _splitTableRow(line).map(healInlineMarkdown).toList();
        final sepIsFull = _isTableSeparator(tailLines[i + 1]);
        final align = sepIsFull ? _parseTableAlign(tailLines[i + 1]) : null;
        final rows = <List<String>>[];
        i += 2;
        if (sepIsFull) {
          while (i < tailLines.length &&
              tailLines[i].trim().isNotEmpty &&
              tailLines[i].contains('|')) {
            rows.add(_splitTableRow(tailLines[i]).map(healInlineMarkdown).toList());
            i++;
          }
        }
        final blockComplete =
            sepIsFull && _isConfirmedBlockEnd(tailLines, i, streamFinished);
        commit(
          TableBlock(
            id: nextId(),
            headers: headers,
            rows: rows,
            align: align,
            headerInlines: options.parseInlines
                ? headers.map(parseInlineMarkdown).toList()
                : null,
            rowInlines: options.parseInlines
                ? rows.map((r) => r.map(parseInlineMarkdown).toList()).toList()
                : null,
            isComplete: blockComplete,
          ),
          i,
        );
        continue;
      }

      if (trimmed.startsWith('>')) {
        final quoteLines = <String>[];
        while (i < tailLines.length && tailLines[i].trim().startsWith('>')) {
          var q = tailLines[i].trim().substring(1);
          if (q.startsWith(' ')) q = q.substring(1);
          quoteLines.add(q);
          i++;
        }
        final blockComplete = _isConfirmedBlockEnd(tailLines, i, streamFinished);
        final joined = quoteLines.join('\n');
        final text = blockComplete ? joined : healInlineMarkdown(joined);
        commit(
          BlockquoteBlock(
            id: nextId(),
            text: text,
            inlines: options.parseInlines ? parseInlineMarkdown(text) : null,
            isComplete: blockComplete,
          ),
          i,
        );
        continue;
      }

      final listStart = _parseListItem(line);
      if (listStart != null) {
        final ordered = listStart.ordered;
        final items = <String>[];
        final checked = <bool?>[];
        var hasTask = false;

        while (i < tailLines.length) {
          final item = _parseListItem(tailLines[i]);
          if (item != null && item.ordered == ordered) {
            items.add(item.text);
            checked.add(item.checked);
            if (item.checked != null) hasTask = true;
            i++;
            continue;
          }
          if (items.isNotEmpty && _listContinuationRegex.hasMatch(tailLines[i])) {
            items[items.length - 1] = '${items.last}\n${tailLines[i].trim()}';
            i++;
            continue;
          }
          break;
        }

        final blockComplete = _isConfirmedBlockEnd(tailLines, i, streamFinished);
        if (!blockComplete && items.isNotEmpty) {
          items[items.length - 1] = healInlineMarkdown(items.last);
        }
        commit(
          ListBlock(
            id: nextId(),
            ordered: ordered,
            items: items,
            checked: hasTask ? checked : null,
            itemInlines: options.parseInlines
                ? items.map(parseInlineMarkdown).toList()
                : null,
            isComplete: blockComplete,
          ),
          i,
        );
        continue;
      }

      final paraLines = <String>[line];
      i++;
      while (i < tailLines.length) {
        final next = tailLines[i];
        final nextTrim = next.trim();
        if (nextTrim.isEmpty ||
            nextTrim.startsWith('```') ||
            nextTrim.startsWith(r'$$') ||
            nextTrim.startsWith(_thinkOpen) ||
            nextTrim.startsWith('>') ||
            _thematicBreakRegex.hasMatch(nextTrim) ||
            _headingRegex.hasMatch(next) ||
            _parseListItem(next) != null ||
            _startsTable(tailLines, i, streamFinished)) {
          break;
        }
        paraLines.add(next);
        i++;
      }
      final blockComplete = _isConfirmedBlockEnd(tailLines, i, streamFinished);
      final rawPara = paraLines.join('\n');
      final text = blockComplete ? rawPara : healInlineMarkdown(rawPara);
      commit(
        ParagraphBlock(
          id: nextId(),
          text: text,
          inlines: options.parseInlines ? parseInlineMarkdown(text) : null,
          isComplete: blockComplete,
        ),
        i,
      );
    }

    if (newlyFrozenCount > 0) {
      _frozenBlocks.addAll(blocks.sublist(0, newlyFrozenCount));
      if (consumedLines >= tailLines.length) {
        _frozenCharOffset = _normalized.length;
      } else {
        var offset = _frozenCharOffset;
        for (var l = 0; l < consumedLines; l++) {
          offset += tailLines[l].length + 1;
        }
        _frozenCharOffset = offset < _normalized.length ? offset : _normalized.length;
      }
    }

    _cachedBlocks = [
      ..._frozenBlocks,
      ...blocks.sublist(newlyFrozenCount),
    ];
    return getSnapshot();
  }
}
