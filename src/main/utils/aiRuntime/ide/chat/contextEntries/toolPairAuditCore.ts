/**
 * 发送视图工具配对审计内核
 *
 * 工具声明的识别口径与上下文编辑侧共用同一套规则（toolPairCore）：
 * 同一 id 的调用侧与结果侧必须同时在场，否则视为配对断裂——
 * 结果被裁剪而调用仍在、调用被裁剪而结果仍在，均计为断裂。
 */
import { isToolPairBalanced, parseToolDeclarations } from './toolPairCore';
import { isMessageEntry, type ContextEntry } from './types';

/** 参与配对审计的消息项（最小形状） */
export interface ToolAuditItem {
  /** 来源条目 id */
  entryId: string;
  /** 角色 */
  role: string;
  /** 正文（发送视图口径） */
  content: string;
  /** 正文是否已被裁剪占位替换 */
  trimmed: boolean;
  /** 是否为压缩摘要投影 */
  summary: boolean;
}

/** 落库条目 id → 原始正文索引（裁剪前的工具声明来源） */
function buildOriginalContent(entries: readonly ContextEntry[]): Map<string, string> {
  const originalContent = new Map<string, string>();
  for (const entry of entries) {
    if (isMessageEntry(entry)) {
      originalContent.set(entry.id, entry.content);
    }
  }
  return originalContent;
}

/**
 * 审计发送视图的工具配对
 *
 * @param items 最终发送视图消息项
 * @param entries 落库条目序列（提供裁剪前的原始正文）
 * @returns 配对断裂的工具调用 id（升序）
 */
export function auditToolPairs(
  items: readonly ToolAuditItem[],
  entries: readonly ContextEntry[],
): string[] {
  const originalContent = buildOriginalContent(entries);
  /** 调用侧在场 id */
  const callSide = new Set<string>();
  /** 结果侧在场 id */
  const resultSide = new Set<string>();
  /** 参与审计的 id（视图内条目引用过的） */
  const universe = new Set<string>();

  for (const item of items) {
    if (item.summary) {
      continue;
    }
    const original = originalContent.get(item.entryId) ?? item.content;
    const declarations = parseToolDeclarations(original, item.role);
    for (const declaration of declarations) {
      universe.add(declaration.id);
    }
    if (item.trimmed) {
      continue;
    }
    for (const declaration of declarations) {
      if (declaration.side === 'call') {
        callSide.add(declaration.id);
      } else {
        resultSide.add(declaration.id);
      }
    }
  }
  const broken: string[] = [];
  for (const id of universe) {
    const balanced = isToolPairBalanced({
      calls: callSide.has(id) ? 1 : 0,
      results: resultSide.has(id) ? 1 : 0,
    });
    if (!balanced) {
      broken.push(id);
    }
  }
  return broken.sort();
}
