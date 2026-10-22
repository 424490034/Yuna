/**
 * 上下文手动编辑内核（用户删除 / 替换历史条目）
 *
 * 关键口径：
 * - 编辑为追加式：成功后追加一条 context_edit 条目，记录操作便于回溯；
 * - 工具配对必须配平：删除时连带删除配对方，替换若破坏配对则整体拒绝；
 * - 拒绝时原样返回原序列，绝不部分应用；本模块不抛异常。
 *
 * 工具配对的识别与配平判定见 toolPairCore（调用侧 / 结果侧声明口径）。
 */
import {
  CONTEXT_ENTRY_VERSION,
  isMessageEntry,
  type ContextEditContextEntry,
  type ContextEntry,
} from './types';
import {
  buildToolPairIndex,
  countToolPairSides,
  isToolPairBalanced,
  readDeclaredToolIds,
  type ToolPairSide,
} from './toolPairCore';

/** 编辑请求 */
export interface ContextEditRequest {
  /** 操作类型 */
  kind: 'delete' | 'replace';
  /** 目标条目 id */
  targetEntryId: string;
  /** 替换正文（replace 时必填） */
  replacement?: string;
}

/** 拒绝原因码 */
export type ContextEditRejectReason =
  | 'not-found'
  | 'missing-replacement'
  | 'broken-tool-pair'
  | 'invalid-target';

/** 编辑结果 */
export interface ContextEditOutcome {
  /** 是否应用成功 */
  ok: boolean;
  /** 拒绝原因码 */
  reason?: ContextEditRejectReason;
  /** 人类可读说明 */
  message?: string;
  /** 应用后的条目序列（成功时） */
  entries: ContextEntry[];
  /** 被牵连的条目 id（工具配对连带删除） */
  cascadedEntryIds: string[];
  /** 追加的编辑条目（成功时非空） */
  editEntry: ContextEditContextEntry | null;
}

/** 编辑可选项 */
export interface ContextEditOptions {
  /** 编辑条目 id 生成器 */
  createId?: () => string;
  /** 编辑条目时间戳（缺省取当前时间） */
  now?: number;
}

/** 编辑内部参数 */
interface EditParams {
  /** 原条目序列 */
  entries: readonly ContextEntry[];
  /** 失败时回退用的序列副本 */
  original: ContextEntry[];
  /** 目标条目下标 */
  targetPosition: number;
  /** 编辑请求 */
  request: ContextEditRequest;
  /** 可选项 */
  options: ContextEditOptions;
}

/** 编辑条目 id 自增序号（保证同毫秒内生成的 id 不重复） */
let editIdSeq = 0;

/** 生成缺省编辑条目 id */
function defaultEditId(timestamp: number): string {
  editIdSeq += 1;
  return `ctx-edit-${timestamp}-${editIdSeq}`;
}

/** 替换消息条目的正文（角色与其它字段保持不变） */
function replaceContent(entry: ContextEntry, content: string): ContextEntry {
  if (entry.kind === 'message' || entry.kind === 'custom_message') {
    return { ...entry, content };
  }
  return entry;
}

/** 构造拒绝结果（原样返回原序列，不做部分应用） */
function rejectEdit(
  entries: ContextEntry[],
  reason: ContextEditRejectReason,
  message: string,
): ContextEditOutcome {
  return { ok: false, reason, message, entries, cascadedEntryIds: [], editEntry: null };
}

/** 构造追加的编辑条目 */
function buildEditEntry(params: EditParams): ContextEditContextEntry {
  const { request, entries, options } = params;
  const timestamp = options.now ?? Date.now();
  const id = options.createId ? options.createId() : defaultEditId(timestamp);
  const parent = entries[entries.length - 1];
  const replacement = typeof request.replacement === 'string' ? request.replacement : undefined;
  return {
    id,
    parentId: parent ? parent.id : null,
    timestamp,
    version: CONTEXT_ENTRY_VERSION,
    kind: 'context_edit',
    action: request.kind === 'replace' ? 'replace' : 'delete',
    targetEntryId: request.targetEntryId,
    ...(replacement !== undefined ? { replacement } : {}),
  };
}

/** 收集因目标移除而悬空的一侧条目下标（仅一层连带） */
function collectOrphanSides(params: {
  /** 工具 id 索引 */
  index: Map<string, ToolPairSide>;
  /** 已移除条目下标 */
  removed: Set<number>;
  /** 受影响的工具调用 id */
  affected: Set<string>;
}): Set<number> {
  const { index, removed, affected } = params;
  const cascade = new Set<number>();
  for (const id of affected) {
    const side = index.get(id);
    if (!side) {
      continue;
    }
    const counts = countToolPairSides(index, id, removed);
    if (counts.calls > 0 && counts.results === 0) {
      for (const position of side.calls) {
        if (!removed.has(position)) {
          cascade.add(position);
        }
      }
    } else if (counts.results > 0 && counts.calls === 0) {
      for (const position of side.results) {
        if (!removed.has(position)) {
          cascade.add(position);
        }
      }
    }
  }
  return cascade;
}

/** 执行删除编辑（连带删除配对方，保证工具配对不悬空） */
function applyDeleteEdit(params: EditParams): ContextEditOutcome {
  const { entries, original, targetPosition } = params;
  const index = buildToolPairIndex(entries);
  const removed = new Set<number>([targetPosition]);
  const affected = new Set<string>(readDeclaredToolIds(entries[targetPosition]));
  const cascade = collectOrphanSides({ index, removed, affected });
  for (const position of cascade) {
    removed.add(position);
    for (const id of readDeclaredToolIds(entries[position])) {
      affected.add(id);
    }
  }
  for (const id of affected) {
    if (!isToolPairBalanced(countToolPairSides(index, id, removed))) {
      return rejectEdit(original, 'broken-tool-pair', '工具配对无法配平，编辑未应用');
    }
  }
  const cascadedEntryIds = [...cascade].map((position) => entries[position].id);
  const editEntry = buildEditEntry(params);
  const nextEntries = entries.filter((_entry, position) => !removed.has(position));
  nextEntries.push(editEntry);
  return { ok: true, entries: nextEntries, cascadedEntryIds, editEntry };
}

/** 执行替换编辑（替换后配对失衡则整体拒绝） */
function applyReplaceEdit(params: EditParams): ContextEditOutcome {
  const { entries, original, targetPosition, request } = params;
  const target = entries[targetPosition];
  const replacement = typeof request.replacement === 'string' ? request.replacement : '';
  const replaced = replaceContent(target, replacement);
  const nextEntries = entries.map((entry, position) =>
    position === targetPosition ? replaced : entry,
  );
  const affected = new Set<string>(readDeclaredToolIds(target));
  for (const id of readDeclaredToolIds(replaced)) {
    affected.add(id);
  }
  const index = buildToolPairIndex(nextEntries);
  const empty = new Set<number>();
  for (const id of affected) {
    if (!isToolPairBalanced(countToolPairSides(index, id, empty))) {
      return rejectEdit(original, 'broken-tool-pair', '替换后工具配对无法配平，编辑未应用');
    }
  }
  const editEntry = buildEditEntry(params);
  return { ok: true, entries: [...nextEntries, editEntry], cascadedEntryIds: [], editEntry };
}

/**
 * 应用一次上下文手动编辑
 *
 * @param entries 原条目序列
 * @param request 编辑请求（删除 / 替换）
 * @param options 可选项（编辑条目 id 与时间戳注入）
 * @returns 编辑结果（拒绝时原样返回原序列）
 */
export function applyContextEdit(
  entries: readonly ContextEntry[],
  request: ContextEditRequest,
  options: ContextEditOptions = {},
): ContextEditOutcome {
  const original: ContextEntry[] = [...entries];
  const action: string = request.kind;
  if (action !== 'delete' && action !== 'replace') {
    return rejectEdit(original, 'invalid-target', `不支持的编辑类型：${action}`);
  }
  const targetPosition = entries.findIndex((entry) => entry.id === request.targetEntryId);
  if (targetPosition < 0) {
    return rejectEdit(original, 'not-found', `未找到目标条目：${request.targetEntryId}`);
  }
  if (!isMessageEntry(entries[targetPosition])) {
    return rejectEdit(original, 'invalid-target', `目标条目不是消息型条目：${request.targetEntryId}`);
  }
  if (action === 'replace' && typeof request.replacement !== 'string') {
    return rejectEdit(original, 'missing-replacement', '替换操作必须提供替换正文');
  }
  if (action === 'delete') {
    return applyDeleteEdit({ entries, original, targetPosition, request, options });
  }
  return applyReplaceEdit({ entries, original, targetPosition, request, options });
}
