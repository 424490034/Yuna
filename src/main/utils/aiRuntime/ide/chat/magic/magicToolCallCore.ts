/**
 * magicToolCallCore — 解析辅助模型回复中的草稿工具调用。
 *
 * 辅助模型是纯文本补全，不能发原生工具调用；因此回复里用一个 JSON 对象
 * 或 JSON 数组描述 replace/read/search。解析只接受完整对象，半截调用不会执行。
 */

/** 草稿工具名 */
export type MagicDraftToolName = 'replace' | 'read' | 'search';

/** 一次草稿工具调用 */
export interface MagicDraftCall {
  /** 工具名 */
  name: MagicDraftToolName;
  /** 已规范化的参数 */
  arguments: Record<string, unknown>;
}

/** 解析结果 */
export interface MagicDraftCallParse {
  /** 解析出的调用，保持回复顺序 */
  calls: MagicDraftCall[];
  /** 回复看起来像调用但无法完整解析 */
  attempted: boolean;
}

/** 允许的工具名 */
const TOOL_NAMES: ReadonlySet<string> = new Set(['replace', 'read', 'search']);

/** fenced 代码块（```json / ```tool_code / ```） */
const FENCE = /```[^\n]*\n([\s\S]*?)```/g;

/** 单行 JSON 对象 */
const JSON_LINE = /^\s*\{[\s\S]*\}\s*$/;

/** 记录对象类型 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 尝试 JSON.parse，失败返回 undefined */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** 把单条 JSON 条目规范化为调用；无法识别返回 undefined */
function toCall(entry: unknown): MagicDraftCall | undefined {
  if (!isRecord(entry)) {
    return undefined;
  }
  const directName = typeof entry.name === 'string' ? entry.name : undefined;
  if (directName !== undefined && TOOL_NAMES.has(directName)) {
    const args =
      (isRecord(entry.arguments) ? entry.arguments : undefined) ??
      (isRecord(entry.parameters) ? entry.parameters : undefined);
    return args === undefined ? undefined : { name: directName as MagicDraftToolName, arguments: normalizeArgs(directName, args) };
  }
  const keys = Object.keys(entry);
  const only = keys[0];
  if (keys.length === 1 && only !== undefined && TOOL_NAMES.has(only) && isRecord(entry[only])) {
    return { name: only as MagicDraftToolName, arguments: normalizeArgs(only, entry[only] as Record<string, unknown>) };
  }
  const fn = entry.function;
  if (isRecord(fn)) {
    return toCall(fn);
  }
  return undefined;
}

/** 把字符串形式的数字/布尔值转成 schema 期望类型 */
function normalizeArgs(name: string, args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...args };
  if (name === 'replace') {
    if (typeof out.replace_all === 'string' && (out.replace_all === 'true' || out.replace_all === 'false')) {
      out.replace_all = out.replace_all === 'true';
    }
  } else {
    for (const key of ['start_line', 'end_line']) {
      const value = out[key];
      if (typeof value === 'string' && /^[+-]?\d+$/.test(value)) {
        out[key] = Number(value);
      }
    }
  }
  return out;
}

/** 解析一段文本中的单个 JSON 值（数组或对象） */
function collectFromValue(value: unknown, calls: MagicDraftCall[]): void {
  const entries = Array.isArray(value) ? value : [value];
  for (const entry of entries) {
    const call = toCall(entry);
    if (call !== undefined) {
      calls.push(call);
    }
  }
}

/** 解析 fenced 代码块内的调用 */
function collectFromFence(body: string, calls: MagicDraftCall[]): boolean {
  const trimmed = body.trim();
  if (trimmed === '') {
    return false;
  }
  const value = parseJson(trimmed);
  if (value !== undefined) {
    collectFromValue(value, calls);
    return true;
  }
  return false;
}

/** 解析回复中的草稿工具调用 */
export function parseMagicDraftCalls(text: string): MagicDraftCallParse {
  const calls: MagicDraftCall[] = [];
  let attempted = false;
  const withoutFences: string[] = [];
  let cursor = 0;
  for (const match of text.matchAll(FENCE)) {
    const index = match.index ?? 0;
    withoutFences.push(text.slice(cursor, index));
    cursor = index + match[0].length;
    if (collectFromFence(match[1] ?? '', calls)) {
      attempted = true;
    }
  }
  withoutFences.push(text.slice(cursor));
  const outside = withoutFences.join('\n').trim();
  if (outside !== '') {
    const whole = parseJson(outside);
    if (whole !== undefined) {
      collectFromValue(whole, calls);
      attempted = true;
    } else {
      for (const line of outside.split('\n')) {
        if (!JSON_LINE.test(line)) {
          continue;
        }
        const value = parseJson(line.trim());
        if (value !== undefined) {
          collectFromValue(value, calls);
          attempted = true;
        }
      }
    }
  }
  if (!attempted && /\b(?:replace|read|search)\s*\(/.test(text)) {
    attempted = true;
  }
  return { calls, attempted };
}
