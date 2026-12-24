/**
 * 容错 JSON 解析纯模块
 *
 * 适用场景：用户粘贴或外部文件携带的 JSON 文本可能包含 BOM、代码块围栏、
 * 前后说明文字、尾逗号，或因复制/流式截断而缺少闭括号。
 * 合法 JSON 仍走原生 `JSON.parse`，保持完全一致的行为；仅在解析失败时进入修复流程。
 */

/** 去除 UTF-8 BOM（仅处理文本开头的一个 BOM） */
function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** 判断字符是否为 JSON 空白 */
function isJsonWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
}

/** 从指定起点扫描，返回首个平衡容器的结束下标；未闭合返回 -1 */
function findBalancedEnd(text: string, start: number): number {
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{' || ch === '[') {
      stack.push(ch);
      continue;
    }
    if (ch === '}' || ch === ']') {
      if (stack.length === 0) {
        return -1;
      }
      stack.pop();
      if (stack.length === 0) {
        return i;
      }
    }
  }
  return -1;
}

/** 补齐未闭合的字符串与容器括号（用于被截断的 JSON） */
function closeUnclosedContainers(text: string): string {
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{' || ch === '[') {
      stack.push(ch);
    } else if ((ch === '}' || ch === ']') && stack.length > 0) {
      stack.pop();
    }
  }
  let repaired = text;
  if (inString) {
    repaired += escaped ? '\\"' : '"';
  }
  for (let i = stack.length - 1; i >= 0; i--) {
    repaired += stack[i] === '{' ? '}' : ']';
  }
  return repaired;
}

/** 移除对象/数组末尾的多余逗号（字符串内容保持原样） */
function stripTrailingCommas(text: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === ',') {
      let next = i + 1;
      while (next < text.length && isJsonWhitespace(text[next])) {
        next++;
      }
      if (text[next] === '}' || text[next] === ']') {
        continue;
      }
    }
    out += ch;
  }
  return out;
}

/** 生成用于错误提示的短片段 */
function previewText(text: string): string {
  const compact = text.replace(/\s+/g, ' ').trim();
  return compact.length > 80 ? `${compact.slice(0, 80)}…` : compact;
}

/**
 * 解析 JSON 文本并做有限容错修复。
 *
 * 支持：BOM、代码块围栏、前后说明文字、尾逗号、以及缺失的闭括号/闭字符串。
 * 合法 JSON 与 `JSON.parse` 行为一致；无法修复时抛出带片段的可读错误。
 */
export function parseJsonWithRepair<T>(text: string): T {
  if (typeof text !== 'string') {
    throw new Error('JSON 解析失败：输入不是字符串');
  }
  const normalized = stripBom(text);
  const trimmed = normalized.trim();
  if (trimmed.length === 0) {
    throw new Error('JSON 解析失败：输入为空');
  }
  // info 合法 JSON 直接交给原生解析，保持精确语义
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    // info 原生解析失败后进入修复流程
  }
  // info 依次尝试文本中每个容器起点，跳过说明文字里的括号干扰
  for (let start = 0; start < normalized.length; start++) {
    const ch = normalized[start];
    if (ch !== '{' && ch !== '[') {
      continue;
    }
    const end = findBalancedEnd(normalized, start);
    const candidate = end >= 0 ? normalized.slice(start, end + 1) : normalized.slice(start);
    const repaired = stripTrailingCommas(closeUnclosedContainers(candidate));
    try {
      return JSON.parse(repaired) as T;
    } catch {
      // info 当前起点不可解析，继续尝试后续容器起点
    }
  }
  throw new Error(`JSON 解析失败：未找到可解析的对象或数组（片段：${previewText(normalized)}）`);
}
