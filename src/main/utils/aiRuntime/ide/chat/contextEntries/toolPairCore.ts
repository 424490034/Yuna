/**
 * 上下文编辑的工具配对审计内核
 *
 * 供上下文手动编辑（删除 / 替换）判断「工具调用与其结果」是否配平：
 * - 调用侧声明：toolUseId 字段、type=tool-call 块、结构化助手载荷的 tool 块；
 * - 结果侧声明：toolCallId 字段（type=tool-result 块）；
 * - 结构化助手载荷的 tool 块若内联了结果，则同一条目同时声明调用侧与结果侧（自配对）；
 * - 同一 id 的调用侧与结果侧条目必须同时存在或同时消失，否则视为配对失衡。
 *
 * 本模块为纯函数，不抛异常：非法正文一律视为「无工具声明」。
 */
import { isMessageEntry, type ContextEntry } from './types';

/** 工具声明（工具调用 id + 所属侧） */
export interface ToolDeclaration {
  /** 工具调用 id */
  id: string;
  /** 声明侧：call = 调用侧，result = 结果侧 */
  side: 'call' | 'result';
}

/** 工具 id 索引（id → 两侧声明该 id 的条目下标） */
export interface ToolPairSide {
  /** 调用侧条目下标 */
  calls: number[];
  /** 结果侧条目下标 */
  results: number[];
}

/** 两侧存活数量 */
export interface ToolPairCounts {
  /** 调用侧存活条目数 */
  calls: number;
  /** 结果侧存活条目数 */
  results: number;
}

/** 判定值是否为普通对象 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取字符串字段 */
function readString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === 'string' ? value : '';
}

/** 收集 JSON 载荷内的工具声明 */
function collectDeclarations(value: unknown, role: string, out: ToolDeclaration[]): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectDeclarations(item, role, out);
    }
    return;
  }
  if (!isPlainObject(value)) {
    return;
  }
  // 结构化助手载荷：tool 块声明调用侧 id；块内结果非空时同时声明结果侧（构成自配对）
  if (value._asyncAssistant === 1 && Array.isArray(value.parts)) {
    for (const part of value.parts) {
      if (!isPlainObject(part) || part.type !== 'tool') {
        continue;
      }
      const toolUseId = readString(part, 'toolUseId');
      if (!toolUseId) {
        continue;
      }
      out.push({ id: toolUseId, side: 'call' });
      if (readString(part, 'result') || part.resultStructured !== undefined) {
        out.push({ id: toolUseId, side: 'result' });
      }
    }
    return;
  }
  const type = readString(value, 'type');
  const toolCallId = readString(value, 'toolCallId');
  const toolUseId = readString(value, 'toolUseId');
  if (type === 'tool-call') {
    const id = toolCallId || toolUseId;
    if (id) {
      out.push({ id, side: 'call' });
    }
    return;
  }
  if (type === 'tool-result') {
    if (toolCallId) {
      out.push({ id: toolCallId, side: 'result' });
    }
    return;
  }
  if (toolUseId) {
    out.push({ id: toolUseId, side: 'call' });
    return;
  }
  if (toolCallId) {
    out.push({ id: toolCallId, side: role === 'tool' ? 'result' : 'call' });
  }
}

/** 解析消息正文中的工具声明 */
export function parseToolDeclarations(content: string, role: string): ToolDeclaration[] {
  const trimmed = content.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    const out: ToolDeclaration[] = [];
    collectDeclarations(parsed, role, out);
    return out;
  } catch {
    return [];
  }
}

/** 读取条目声明的工具 id 集合（非消息型条目返回空数组） */
export function readDeclaredToolIds(entry: ContextEntry): string[] {
  if (!isMessageEntry(entry)) {
    return [];
  }
  return parseToolDeclarations(entry.content, entry.role).map((declaration) => declaration.id);
}

/** 构建工具 id 索引 */
export function buildToolPairIndex(entries: readonly ContextEntry[]): Map<string, ToolPairSide> {
  const index = new Map<string, ToolPairSide>();
  entries.forEach((entry, position) => {
    if (!isMessageEntry(entry)) {
      return;
    }
    for (const declaration of parseToolDeclarations(entry.content, entry.role)) {
      const side = index.get(declaration.id) ?? { calls: [], results: [] };
      if (declaration.side === 'call') {
        side.calls.push(position);
      } else {
        side.results.push(position);
      }
      index.set(declaration.id, side);
    }
  });
  return index;
}

/** 统计移除指定条目后某 id 两侧的存活数量 */
export function countToolPairSides(
  index: Map<string, ToolPairSide>,
  id: string,
  removed: ReadonlySet<number>,
): ToolPairCounts {
  const side = index.get(id);
  if (!side) {
    return { calls: 0, results: 0 };
  }
  let calls = 0;
  let results = 0;
  for (const position of side.calls) {
    if (!removed.has(position)) {
      calls += 1;
    }
  }
  for (const position of side.results) {
    if (!removed.has(position)) {
      results += 1;
    }
  }
  return { calls, results };
}

/** 判定配对是否平衡（两侧同时存在或同时消失） */
export function isToolPairBalanced(counts: ToolPairCounts): boolean {
  return (counts.calls > 0) === (counts.results > 0);
}
