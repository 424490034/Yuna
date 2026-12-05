/**
 * Gemini/Gemma 3 文本工具协议增量解码器
 *
 * 口径：
 * - 工具调用写成 ```tool_code 围栏内的 Python 调用表达式（`default_api.NAME(kw=v, ...)`）；
 * - 一轮可含多个调用（每行一个，或包成 Python 列表 `[a, b]`），一并解析；
 * - ```thinking 私有推理与 ```tool_outputs 结果块不作为可见文本输出；
 * - 未闭合围栏留缓冲等待后续块，截断时丢弃半帧不泄漏。
 */
import type { DialectParseResult, DialectSegment, IncrementalToolCallDecoder } from './decoder';
import type { DialectToolCall } from './types';

const CODE_OPEN = '```tool_code';
const THINKING_OPEN = '```thinking';
const OUTPUTS_OPEN = '```tool_outputs';
const FENCE = '```';
const CALL_PREFIX = 'default_api.';

/** Python 字符串/注释跳读 */
function skipPySpan(body: string, index: number): number {
  const ch = body[index];
  if (ch === '"' || ch === "'") {
    return skipString(body, index);
  }
  if (ch === '#') {
    const newline = body.indexOf('\n', index + 1);
    return newline === -1 ? body.length : newline + 1;
  }
  return -1;
}

/** 跳过从 Quote 开始的 Python 字符串字面量（含三引号与转义） */
function skipString(body: string, index: number): number {
  const quote = body[index];
  const triple = quote + quote + quote;
  if (body.startsWith(triple, index)) {
    const close = body.indexOf(triple, index + 3);
    return close === -1 ? body.length : close + 3;
  }
  let cursor = index + 1;
  while (cursor < body.length) {
    const ch = body[cursor];
    if (ch === '\\') {
      cursor += 2;
      continue;
    }
    if (ch === quote) {
      return cursor + 1;
    }
    cursor += 1;
  }
  return body.length;
}

/** 跳过空白与注释 */
function skipTrivia(body: string, index: number): number {
  let cursor = index;
  while (cursor < body.length) {
    const ch = body[cursor];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      cursor += 1;
      continue;
    }
    if (ch === '#') {
      const newline = body.indexOf('\n', cursor + 1);
      cursor = newline === -1 ? body.length : newline + 1;
      continue;
    }
    break;
  }
  return cursor;
}

/** 匹配开括号到对应闭括号（字符串感知） */
function matchClose(body: string, openIndex: number): number {
  const open = body[openIndex];
  const close = open === '(' ? ')' : open === '[' ? ']' : open === '{' ? '}' : '';
  if (!close) {
    return -1;
  }
  let depth = 0;
  let cursor = openIndex;
  while (cursor < body.length) {
    const skipped = skipPySpan(body, cursor);
    if (skipped !== -1) {
      cursor = skipped;
      continue;
    }
    const ch = body[cursor];
    if (ch === open) {
      depth += 1;
    } else if (ch === close) {
      depth -= 1;
      if (depth === 0) {
        return cursor;
      }
    }
    cursor += 1;
  }
  return -1;
}

/** 顶层分隔切分（引号/括号内不切） */
function splitTopLevel(text: string, separator: string): string[] {
  const parts: string[] = [];
  let current = '';
  let cursor = 0;
  const openers = new Set(['(', '[', '{']);
  const closers = new Set([')', ']', '}']);
  let depth = 0;
  while (cursor < text.length) {
    const skipped = skipPySpan(text, cursor);
    if (skipped !== -1) {
      current += text.slice(cursor, skipped);
      cursor = skipped;
      continue;
    }
    const ch = text[cursor];
    if (openers.has(ch)) {
      depth += 1;
    } else if (closers.has(ch)) {
      depth = Math.max(0, depth - 1);
    }
    if (ch === separator && depth === 0) {
      parts.push(current);
      current = '';
      cursor += 1;
      continue;
    }
    current += ch;
    cursor += 1;
  }
  parts.push(current);
  return parts;
}

/** 顶层查找字符（引号/括号内忽略） */
function topLevelIndexOf(text: string, needle: string): number {
  let cursor = 0;
  let depth = 0;
  const openers = new Set(['(', '[', '{']);
  const closers = new Set([')', ']', '}']);
  while (cursor < text.length) {
    const skipped = skipPySpan(text, cursor);
    if (skipped !== -1) {
      cursor = skipped;
      continue;
    }
    const ch = text[cursor];
    if (openers.has(ch)) {
      depth += 1;
    } else if (closers.has(ch)) {
      depth = Math.max(0, depth - 1);
    } else if (ch === needle && depth === 0) {
      return cursor;
    }
    cursor += 1;
  }
  return -1;
}

/** 字符串前缀长度（r/u/b/br/rb，可空） */
function stringPrefixLength(text: string): number | undefined {
  for (const length of [2, 1, 0]) {
    const prefix = text.slice(0, length).toLowerCase();
    if (
      (prefix === '' ||
        prefix === 'r' ||
        prefix === 'u' ||
        prefix === 'b' ||
        prefix === 'br' ||
        prefix === 'rb') &&
      (text[length] === '"' || text[length] === "'")
    ) {
      return length;
    }
  }
  return undefined;
}

/** 还原 Python 字符串转义 */
function unescapePythonString(text: string): string {
  if (!text.includes('\\')) {
    return text;
  }
  let out = '';
  let cursor = 0;
  while (cursor < text.length) {
    const ch = text[cursor];
    if (ch !== '\\') {
      out += ch;
      cursor += 1;
      continue;
    }
    const next = text[cursor + 1];
    if (next && /^[0-7]$/.test(next)) {
      const octal = /^[0-7]{1,3}/.exec(text.slice(cursor + 1))?.[0] ?? '';
      out += String.fromCharCode(parseInt(octal, 8));
      cursor += octal.length + 1;
      continue;
    }
    switch (next) {
      case 'n':
        out += '\n';
        cursor += 2;
        break;
      case 't':
        out += '\t';
        cursor += 2;
        break;
      case 'r':
        out += '\r';
        cursor += 2;
        break;
      case '\\':
        out += '\\';
        cursor += 2;
        break;
      case '"':
        out += '"';
        cursor += 2;
        break;
      case "'":
        out += "'";
        cursor += 2;
        break;
      case 'x': {
        const hex = text.slice(cursor + 2, cursor + 4);
        out += /^[0-9a-fA-F]{2}$/.test(hex) ? String.fromCharCode(parseInt(hex, 16)) : 'x';
        cursor += /^[0-9a-fA-F]{2}$/.test(hex) ? 4 : 2;
        break;
      }
      case 'u': {
        const hex = text.slice(cursor + 2, cursor + 6);
        out += /^[0-9a-fA-F]{4}$/.test(hex) ? String.fromCharCode(parseInt(hex, 16)) : 'u';
        cursor += /^[0-9a-fA-F]{4}$/.test(hex) ? 6 : 2;
        break;
      }
      case undefined:
        out += '\\';
        cursor += 1;
        break;
      default:
        out += next;
        cursor += 2;
        break;
    }
  }
  return out;
}

/** 解析 Python 字符串字面量 */
function decodePythonString(text: string): string {
  const prefix = stringPrefixLength(text) ?? 0;
  const raw = text.slice(0, prefix).toLowerCase().includes('r');
  const quote = text[prefix];
  const triple = quote + quote + quote;
  if (text.startsWith(triple, prefix) && text.length >= prefix + 6 && text.endsWith(triple)) {
    const inner = text.slice(prefix + 3, text.length - 3);
    return raw ? inner : unescapePythonString(inner);
  }
  const inner =
    text.endsWith(quote) && text.length >= prefix + 2
      ? text.slice(prefix + 1, text.length - 1)
      : text.slice(prefix + 1);
  return raw ? inner : unescapePythonString(inner);
}

/** 解析 Python 字面量（字符串/布尔/None/数字/列表/字典） */
function parsePythonValue(raw: string): unknown {
  const text = skipTrivia(raw, 0) === 0 ? raw.trim() : raw.slice(skipTrivia(raw, 0)).trim();
  if (text.length === 0) {
    return '';
  }
  if (text === 'True' || text === 'true') {
    return true;
  }
  if (text === 'False' || text === 'false') {
    return false;
  }
  if (text === 'None' || text === 'null') {
    return null;
  }
  if (stringPrefixLength(text) !== undefined) {
    return decodePythonString(text);
  }
  if (text.startsWith('[')) {
    const end = matchClose(text, 0);
    const inner = text.slice(1, end === -1 ? text.length : end);
    return splitTopLevel(inner, ',')
      .map((part) => part.trim())
      .filter((part) => part.length > 0)
      .map(parsePythonValue);
  }
  if (text.startsWith('{')) {
    const end = matchClose(text, 0);
    const inner = text.slice(1, end === -1 ? text.length : end);
    const out: Record<string, unknown> = {};
    for (const segment of splitTopLevel(inner, ',')) {
      const trimmed = segment.trim();
      if (!trimmed) {
        continue;
      }
      const colon = topLevelIndexOf(trimmed, ':');
      if (colon === -1) {
        continue;
      }
      const keyRaw = trimmed.slice(0, colon).trim();
      const key =
        stringPrefixLength(keyRaw) !== undefined ? decodePythonString(keyRaw) : keyRaw;
      out[key] = parsePythonValue(trimmed.slice(colon + 1));
    }
    return out;
  }
  if (/^[+-]?(\d|\.)/.test(text)) {
    const num = Number(text);
    if (!Number.isNaN(num)) {
      return num;
    }
  }
  return text;
}

/** 解析关键字参数（`k=v` 逗号分隔；位置参数忽略） */
function parsePythonKwargs(text: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const segment of splitTopLevel(text, ',')) {
    const trimmed = segment.trim();
    if (!trimmed) {
      continue;
    }
    const eq = topLevelIndexOf(trimmed, '=');
    if (eq === -1) {
      continue;
    }
    const key = trimmed.slice(0, eq).trim();
    if (!/^[A-Za-z_]\w*$/.test(key)) {
      continue;
    }
    out[key] = parsePythonValue(trimmed.slice(eq + 1));
  }
  return out;
}

/**
 * 从 ```tool_code 正文解析全部 default_api 调用。
 * @param body 围栏正文
 * @returns 调用列表
 */
export function parseGeminiCalls(body: string): DialectToolCall[] {
  const calls: DialectToolCall[] = [];
  let cursor = 0;
  while (cursor < body.length) {
    const skipped = skipPySpan(body, cursor);
    if (skipped !== -1) {
      cursor = skipped;
      continue;
    }
    if (!body.startsWith(CALL_PREFIX, cursor)) {
      cursor += 1;
      continue;
    }
    const nameStart = cursor + CALL_PREFIX.length;
    const nameMatch = /^[A-Za-z_]\w*/.exec(body.slice(nameStart));
    if (!nameMatch) {
      cursor += 1;
      continue;
    }
    const openIndex = skipTrivia(body, nameStart + nameMatch[0].length);
    if (body[openIndex] !== '(') {
      cursor = nameStart;
      continue;
    }
    const closeIndex = matchClose(body, openIndex);
    if (closeIndex === -1) {
      break;
    }
    calls.push({
      name: nameMatch[0],
      args: parsePythonKwargs(body.slice(openIndex + 1, closeIndex)),
      valid: true,
    });
    cursor = closeIndex + 1;
  }
  return calls;
}

/** 计算可安全输出的可见文本长度（保留围栏标记前缀） */
function safeGeminiCut(buffer: string): number {
  let cut = buffer.length;
  for (const marker of [CODE_OPEN, THINKING_OPEN, OUTPUTS_OPEN, FENCE]) {
    const maxProbe = Math.min(marker.length - 1, buffer.length);
    for (let length = maxProbe; length > 0; length -= 1) {
      if (marker.startsWith(buffer.slice(buffer.length - length))) {
        cut = Math.min(cut, buffer.length - length);
        break;
      }
    }
  }
  return cut;
}

/** 非增量解析 */
export function parseGeminiToolCalls(text: string): DialectParseResult {
  const decoder = createGeminiToolCallDecoder();
  const pushed = decoder.push(text);
  const flushed = decoder.flush();
  const mergedSegments = [...pushed.segments, ...flushed.segments];
  return {
    calls: [...pushed.calls, ...flushed.calls],
    text: pushed.text + flushed.text,
    incomplete: pushed.incomplete || flushed.incomplete,
    segments: mergedSegments,
  };
}

/**
 * 创建 Gemini 增量解码器。
 * @returns 增量解码器
 */
export function createGeminiToolCallDecoder(): IncrementalToolCallDecoder {
  let buffer = '';

  /** 消耗缓冲：抽取 tool_code 调用，丢弃 thinking/tool_outputs，输出可见文本 */
  const consume = (final: boolean): DialectParseResult => {
    const calls: DialectToolCall[] = [];
    const segments: DialectSegment[] = [];
    let visible = '';
    const pushText = (text: string): void => {
      if (text) {
        visible += text;
        segments.push({ type: 'text', text });
      }
    };
    let incomplete = false;
    while (buffer.length > 0) {
      const codeIndex = buffer.indexOf(CODE_OPEN);
      const thinkIndex = buffer.indexOf(THINKING_OPEN);
      const outputIndex = buffer.indexOf(OUTPUTS_OPEN);
      const candidates = [codeIndex, thinkIndex, outputIndex].filter((index) => index >= 0);
      if (candidates.length === 0) {
        const cut = final ? buffer.length : safeGeminiCut(buffer);
        pushText(buffer.slice(0, cut));
        buffer = buffer.slice(cut);
        break;
      }
      const nextIndex = Math.min(...candidates);
      pushText(buffer.slice(0, nextIndex));
      if (nextIndex === codeIndex) {
        const bodyStart = nextIndex + CODE_OPEN.length;
        const closeFence = buffer.indexOf(FENCE, bodyStart);
        if (closeFence === -1) {
          if (final) {
            buffer = '';
            break;
          }
          buffer = buffer.slice(nextIndex);
          incomplete = true;
          break;
        }
        const body = buffer.slice(bodyStart, closeFence);
        for (const call of parseGeminiCalls(body)) {
          calls.push(call);
          segments.push({ type: 'call', call });
        }
        buffer = buffer.slice(closeFence + FENCE.length);
        continue;
      }
      // info thinking / tool_outputs 块整段丢弃（非可见文本）
      const fenceIndex = buffer.indexOf(FENCE, nextIndex + 1);
      if (fenceIndex === -1) {
        if (final) {
          buffer = '';
          break;
        }
        buffer = buffer.slice(nextIndex);
        incomplete = true;
        break;
      }
      buffer = buffer.slice(fenceIndex + FENCE.length);
    }
    return { calls, text: visible, incomplete, segments };
  };

  return {
    /** 追加文本块 */
    push(chunk: string): DialectParseResult {
      buffer += chunk;
      return consume(false);
    },
    /** 冲刷剩余缓冲 */
    flush(): DialectParseResult {
      const result = consume(true);
      buffer = '';
      return result;
    },
    /** 当前缓冲 */
    buffered(): string {
      return buffer;
    },
  };
}
