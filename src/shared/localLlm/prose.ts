/**
 * 清理模型返回的正文：去掉开场白、代码围栏、分隔线、结尾说明与整段包裹引号。
 */

// 单独一行的开场白
const PREAMBLE_LINE =
  /^(?:(?:sure|certainly|of course|absolutely)(?:[,!:.]?[ \t]+here(?:'s|\u2019s| is| are)\b.*|[!:])|here(?:'s|\u2019s| is| are)\b.*:)[ \t]*$/i;

// 单独一行的结尾说明
const TRAILING_NOTE =
  /^(?:(?:[([*_]+\s*)?word count\b|[([*_]+\s*note\b|let me know\b|i hope this (?:helps|meets|is what|captures|works)\b|feel free to\b|would you like me to\b)[^\n]*$/i;

// 引号字符
const QUOTE_CHARS = /["“”]/;

// 去掉开头一行的开场白
function stripPreamble(text: string): string {
  const newline = text.indexOf('\n');
  if (newline < 0) {
    return text;
  }
  if (!PREAMBLE_LINE.test(text.slice(0, newline))) {
    return text;
  }
  return text.slice(newline + 1);
}

// 去掉包住全文的代码围栏
function stripFence(text: string): string {
  const match = text.match(/^```[^\n]*\n([\s\S]*?)\n?```$/);
  return match ? match[1] : text;
}

// 去掉首尾的分隔线
function stripRules(text: string): string {
  return text
    .replace(/^(?:-{3,}[ \t]*\r?\n)+/, '')
    .replace(/(?:\r?\n[ \t]*-{3,})+[ \t]*$/, '');
}

// 去掉末尾一行的说明
function stripTrailingNote(text: string): string {
  const newline = text.lastIndexOf('\n');
  if (newline < 0) {
    return text;
  }
  return TRAILING_NOTE.test(text.slice(newline + 1).trim()) ? text.slice(0, newline) : text;
}

// 去掉整段包裹的引号（仅多行且内部无引号时）
function stripWrappingQuotes(text: string): string {
  if (text.length < 2) {
    return text;
  }
  const first = text[0];
  const last = text[text.length - 1];
  if (!((first === '"' && last === '"') || (first === '“' && last === '”'))) {
    return text;
  }
  const inner = text.slice(1, -1);
  if (QUOTE_CHARS.test(inner)) {
    return text;
  }
  return inner.includes('\n') ? inner.trim() : text;
}

// 清理模型返回的正文
export function cleanProse(raw: string): string {
  let text = raw.replace(/\r\n?/g, '\n').trim();
  for (let round = 0; round < 6; round += 1) {
    const before = text;
    text = stripPreamble(text).trim();
    text = stripFence(text).trim();
    text = stripRules(text).trim();
    text = stripTrailingNote(text).trim();
    text = stripRules(text).trim();
    text = stripWrappingQuotes(text);
    if (text === before) {
      break;
    }
  }
  return text;
}
