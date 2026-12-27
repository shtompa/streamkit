import 'types.dart';

final _inlineCurrencyRegex = RegExp(r'^\d+(?:[.,]\d+)*(?:$|[\s,.;:!?)/])');

bool _isInlineWordChar(String? ch) {
  if (ch == null || ch.isEmpty) return false;
  final code = ch.codeUnitAt(0);
  return (code >= 48 && code <= 57) ||
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122);
}

bool _isLikelyInlineMath(String s, int pos) {
  if (pos + 1 >= s.length) return false;
  if (s[pos + 1].trim().isEmpty) return false;
  return !_inlineCurrencyRegex.hasMatch(s.substring(pos + 1));
}

void _pushText(List<InlineNode> nodes, String value) {
  if (value.isEmpty) return;
  if (nodes.isNotEmpty && nodes.last is TextInline) {
    final prev = nodes.removeLast() as TextInline;
    nodes.add(TextInline(prev.value + value));
  } else {
    nodes.add(TextInline(value));
  }
}

int _findClosingBackticks(String s, int from, int len) {
  var i = from;
  while (i < s.length) {
    if (s[i] == r'\') {
      i += 2;
      continue;
    }
    if (s[i] == '`') {
      var run = 0;
      while (i + run < s.length && s[i + run] == '`') run++;
      if (run == len) return i;
      i += run;
      continue;
    }
    i++;
  }
  return -1;
}

int _findClosingDelimiter(String s, int from, String open, String close) {
  var depth = 1;
  var i = from;
  while (i < s.length) {
    if (s[i] == r'\') {
      i += 2;
      continue;
    }
    if (s[i] == open) {
      depth++;
    } else if (s[i] == close) {
      depth--;
      if (depth == 0) return i;
    }
    i++;
  }
  return -1;
}

int _findClosingDouble(String s, int from, String ch, bool intrawordGuard) {
  var openSingle = false;
  var i = from;
  while (i < s.length) {
    if (s[i] == r'\') {
      i += 2;
      continue;
    }
    if (s[i] == '`') {
      var run = 0;
      while (i + run < s.length && s[i + run] == '`') run++;
      final close = _findClosingBackticks(s, i + run, run);
      i = close != -1 ? close + run : i + run;
      continue;
    }
    if (s[i] == ch) {
      var run = 0;
      while (i + run < s.length && s[i + run] == ch) run++;
      if (run >= 2) {
        final next = i + run < s.length ? s[i + run] : null;
        if (!intrawordGuard || !_isInlineWordChar(next)) {
          return (run >= 3 && openSingle) ? i + run - 2 : i;
        }
      } else if (run == 1) {
        final prev = i > 0 ? s[i - 1] : null;
        final next = i + 1 < s.length ? s[i + 1] : null;
        final valid = !intrawordGuard ||
            (!_isInlineWordChar(prev) && !openSingle) ||
            (!_isInlineWordChar(next) && openSingle);
        if (valid) openSingle = !openSingle;
      }
      i += run;
      continue;
    }
    i++;
  }
  return -1;
}

int _findClosingSingle(String s, int from, String ch, bool intrawordGuard) {
  var i = from;
  while (i < s.length) {
    if (s[i] == r'\') {
      i += 2;
      continue;
    }
    if (s[i] == '`') {
      var run = 0;
      while (i + run < s.length && s[i + run] == '`') run++;
      final close = _findClosingBackticks(s, i + run, run);
      i = close != -1 ? close + run : i + run;
      continue;
    }
    if (s[i] == ch) {
      var run = 0;
      while (i + run < s.length && s[i + run] == ch) run++;
      final next = i + 1 < s.length ? s[i + 1] : null;
      if (run == 1 && (!intrawordGuard || !_isInlineWordChar(next))) {
        return i;
      }
      i += run;
      continue;
    }
    i++;
  }
  return -1;
}

/// Parses (already-healed) inline Markdown into a lightweight [InlineNode] AST.
List<InlineNode> parseInlineMarkdown(String input) {
  final nodes = <InlineNode>[];
  var i = 0;

  while (i < input.length) {
    final ch = input[i];

    if (ch == r'\' && i + 1 < input.length) {
      _pushText(nodes, input[i + 1]);
      i += 2;
      continue;
    }

    if (ch == '`') {
      var run = 0;
      while (i + run < input.length && input[i + run] == '`') run++;
      final close = _findClosingBackticks(input, i + run, run);
      if (close != -1) {
        var code = input.substring(i + run, close);
        if (code.length >= 2 &&
            code.startsWith(' ') &&
            code.endsWith(' ') &&
            code.trim().isNotEmpty) {
          code = code.substring(1, code.length - 1);
        }
        nodes.add(CodeInline(code));
        i = close + run;
        continue;
      }
      _pushText(nodes, input.substring(i, i + run));
      i += run;
      continue;
    }

    if (ch == r'$' &&
        (i + 1 >= input.length || input[i + 1] != r'$') &&
        _isLikelyInlineMath(input, i)) {
      var close = -1;
      for (var j = i + 1; j < input.length; j++) {
        if (input[j] == r'\') {
          j++;
          continue;
        }
        if (input[j] == r'$') {
          close = j;
          break;
        }
      }
      if (close != -1 && close > i + 1) {
        nodes.add(MathInline(input.substring(i + 1, close)));
        i = close + 1;
        continue;
      }
    }

    if (ch == '!' && i + 1 < input.length && input[i + 1] == '[') {
      final altEnd = _findClosingDelimiter(input, i + 2, '[', ']');
      if (altEnd != -1 && altEnd + 1 < input.length && input[altEnd + 1] == '(') {
        final urlEnd = _findClosingDelimiter(input, altEnd + 2, '(', ')');
        if (urlEnd != -1) {
          nodes.add(ImageInline(
            alt: input.substring(i + 2, altEnd),
            url: input.substring(altEnd + 2, urlEnd).trim(),
          ));
          i = urlEnd + 1;
          continue;
        }
      }
    }

    if (ch == '[') {
      final labelEnd = _findClosingDelimiter(input, i + 1, '[', ']');
      if (labelEnd != -1 &&
          labelEnd + 1 < input.length &&
          input[labelEnd + 1] == '(') {
        final urlEnd = _findClosingDelimiter(input, labelEnd + 2, '(', ')');
        if (urlEnd != -1) {
          final label = input.substring(i + 1, labelEnd);
          final url = input.substring(labelEnd + 2, urlEnd).trim();
          nodes.add(LinkInline(
            label: label,
            url: url,
            children: parseInlineMarkdown(label),
          ));
          i = urlEnd + 1;
          continue;
        }
      }
    }

    if (input.startsWith('***', i)) {
      final close = input.indexOf('***', i + 3);
      if (close != -1) {
        final inner = input.substring(i + 3, close);
        nodes.add(StrongInline([EmphasisInline(parseInlineMarkdown(inner))]));
        i = close + 3;
        continue;
      }
    }

    if (input.startsWith('**', i)) {
      final close = _findClosingDouble(input, i + 2, '*', false);
      if (close != -1) {
        nodes.add(StrongInline(parseInlineMarkdown(input.substring(i + 2, close))));
        i = close + 2;
        continue;
      }
    }

    final prev = i > 0 ? input[i - 1] : null;
    if (input.startsWith('__', i) && !_isInlineWordChar(prev)) {
      final close = _findClosingDouble(input, i + 2, '_', true);
      if (close != -1) {
        nodes.add(StrongInline(parseInlineMarkdown(input.substring(i + 2, close))));
        i = close + 2;
        continue;
      }
    }

    if (input.startsWith('~~', i)) {
      final close = _findClosingDouble(input, i + 2, '~', false);
      if (close != -1) {
        nodes.add(
          StrikethroughInline(parseInlineMarkdown(input.substring(i + 2, close))),
        );
        i = close + 2;
        continue;
      }
    }

    if (ch == '*') {
      final close = _findClosingSingle(input, i + 1, '*', false);
      if (close != -1) {
        nodes.add(EmphasisInline(parseInlineMarkdown(input.substring(i + 1, close))));
        i = close + 1;
        continue;
      }
    }

    if (ch == '_' && !_isInlineWordChar(prev)) {
      final close = _findClosingSingle(input, i + 1, '_', true);
      if (close != -1) {
        nodes.add(EmphasisInline(parseInlineMarkdown(input.substring(i + 1, close))));
        i = close + 1;
        continue;
      }
    }

    _pushText(nodes, ch);
    i++;
  }

  return nodes;
}
