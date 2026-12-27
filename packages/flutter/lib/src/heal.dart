final _partialImageRegex = RegExp(r'!\[[^\]\n]*\]\([^)\n]*$');
final _partialLinkRegex = RegExp(r'\[([^\]\n]+)\]\([^)\n]*$');
final _currencyRegex = RegExp(r'^\d+(?:[.,]\d+)*(?:$|[\s,.;:!?)/])');

bool _isWordChar(String? ch) {
  if (ch == null || ch.isEmpty) return false;
  final code = ch.codeUnitAt(0);
  return (code >= 48 && code <= 57) ||
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122);
}

int _countRun(String s, int start, String ch) {
  var end = start;
  while (end < s.length && s[end] == ch) {
    end++;
  }
  return end - start;
}

bool _isLikelyMathOpener(String s, int pos) {
  if (pos + 1 >= s.length) return false;
  final next = s[pos + 1];
  if (next.trim().isEmpty) return false;
  return !_currencyRegex.hasMatch(s.substring(pos + 1));
}

void _toggleStack(List<String> stack, String marker) {
  final idx = stack.lastIndexOf(marker);
  if (idx != -1) {
    stack.removeRange(idx, stack.length);
  } else {
    stack.add(marker);
  }
}

/// Safely heals incomplete inline Markdown syntax using a LIFO delimiter stack.
String healInlineMarkdown(String input) {
  if (input.isEmpty) return input;

  var text = input.replaceAll(_partialImageRegex, '');
  text = text.replaceAllMapped(_partialLinkRegex, (m) => m.group(1) ?? '');

  var openCodeRun = 0;
  var inMath = false;
  final stack = <String>[];

  var i = 0;
  while (i < text.length) {
    final ch = text[i];

    if (ch == r'\' && i + 1 < text.length) {
      i += 2;
      continue;
    }

    if (ch == '`') {
      final run = _countRun(text, i, '`');
      if (openCodeRun == 0) {
        if (!inMath) openCodeRun = run;
      } else if (run == openCodeRun) {
        openCodeRun = 0;
      }
      i += run;
      continue;
    }

    if (openCodeRun > 0) {
      i++;
      continue;
    }

    if (ch == r'$') {
      final run = _countRun(text, i, r'$');
      if (run == 1) {
        if (inMath) {
          inMath = false;
          _toggleStack(stack, r'$');
        } else if (_isLikelyMathOpener(text, i)) {
          inMath = true;
          stack.add(r'$');
        }
        i++;
      } else {
        i += run;
      }
      continue;
    }

    if (inMath) {
      i++;
      continue;
    }

    if (ch == '*') {
      final run = _countRun(text, i, '*');
      if (run >= 3) {
        _toggleStack(stack, '***');
        i += 3;
      } else if (run == 2) {
        _toggleStack(stack, '**');
        i += 2;
      } else {
        _toggleStack(stack, '*');
        i++;
      }
      continue;
    }

    if (ch == '_') {
      final run = _countRun(text, i, '_');
      final prev = i > 0 ? text[i - 1] : null;
      final next = i + run < text.length ? text[i + run] : null;
      final canOpen = !_isWordChar(prev);
      final canClose = !_isWordChar(next);

      if (run == 2) {
        final idx = stack.lastIndexOf('__');
        if (idx != -1 && canClose) {
          stack.removeRange(idx, stack.length);
        } else if (idx == -1 && canOpen) {
          stack.add('__');
        }
        i += 2;
      } else if (run == 1) {
        final idx = stack.lastIndexOf('_');
        if (idx != -1 && canClose) {
          stack.removeRange(idx, stack.length);
        } else if (idx == -1 && canOpen) {
          stack.add('_');
        }
        i++;
      } else {
        i += run;
      }
      continue;
    }

    if (ch == '~' && i + 1 < text.length && text[i + 1] == '~') {
      _toggleStack(stack, '~~');
      i += 2;
      continue;
    }

    i++;
  }

  final buffer = StringBuffer(text);
  if (openCodeRun > 0) {
    buffer.write('`' * openCodeRun);
  }
  for (var k = stack.length - 1; k >= 0; k--) {
    buffer.write(stack[k]);
  }
  return buffer.toString();
}
