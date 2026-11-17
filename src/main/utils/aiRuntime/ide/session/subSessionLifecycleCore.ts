/**
 * 子会话生命周期核心
 *
 * 口径：
 * - 父会话删除或归档时，子会话按 cascade/reparent/detach 三种策略处置；
 * - cascade 保留已删除后代的终态，避免归档把删除结果复活；
 * - 结构变更后重建树，确保深度与父子索引一致。
 */

import {
  buildSubSessionTree,
  collectSubSessionDescendants,
} from './subSessionTreeCore';
import {
  SubSessionTreeError,
  type ApplySubSessionLifecycleInput,
  type SubSessionLifecycleResult,
  type SubSessionRecord,
  type SubSessionTreeNode,
} from './subSessionTreeTypes';

/** 树节点还原为存储记录 */
function toRecord(node: SubSessionTreeNode): SubSessionRecord {
  const { depth: _depth, childThreadIds: _childThreadIds, ...record } = node;
  return record;
}

/** 级联处置：父会话与全部后代写入目标状态 */
function applyCascade(
  records: Map<string, SubSessionRecord>,
  tree: ApplySubSessionLifecycleInput['tree'],
  parentThreadId: string,
  targetStatus: 'deleted' | 'archived',
  affected: Set<string>,
): void {
  for (const threadId of collectSubSessionDescendants(tree, parentThreadId)) {
    const record = records.get(threadId);
    if (!record) continue;
    // 已删除的后代保持终态，不被归档复活
    if (targetStatus === 'archived' && record.status === 'deleted') continue;
    record.status = targetStatus;
    affected.add(threadId);
  }
}

/** 提升或脱离处置：只调整直接子会话的父节点 */
function applyMoveChildren(
  records: Map<string, SubSessionRecord>,
  parent: SubSessionTreeNode,
  newParentThreadId: string | null,
  affected: Set<string>,
): void {
  for (const threadId of parent.childThreadIds) {
    const record = records.get(threadId);
    if (!record) continue;
    record.parentThreadId = newParentThreadId;
    affected.add(threadId);
  }
}

/** 应用父会话删除/归档策略 */
export function applySubSessionLifecycle(
  input: ApplySubSessionLifecycleInput,
): SubSessionLifecycleResult {
  const { tree, parentThreadId, action } = input;
  const parent = tree.nodes[parentThreadId];
  if (!parent) {
    throw new SubSessionTreeError('MISSING_THREAD', `子会话不存在：${parentThreadId}`, parentThreadId);
  }
  const childPolicy = input.childPolicy ?? 'cascade';
  const targetStatus = action === 'delete' ? 'deleted' : 'archived';
  // info 目标已是删除终态时归档不生效，避免把删除结果复活
  if (targetStatus === 'archived' && parent.status === 'deleted') {
    return { tree, affectedThreadIds: [] };
  }
  const records = new Map<string, SubSessionRecord>();
  for (const node of Object.values(tree.nodes)) {
    records.set(node.threadId, toRecord(node));
  }
  const affected = new Set<string>([parentThreadId]);
  const parentRecord = records.get(parentThreadId);
  if (parentRecord) {
    parentRecord.status = targetStatus;
  }

  if (childPolicy === 'cascade') {
    applyCascade(records, tree, parentThreadId, targetStatus, affected);
  } else if (childPolicy === 'reparent') {
    applyMoveChildren(records, parent, parent.parentThreadId, affected);
  } else {
    applyMoveChildren(records, parent, null, affected);
  }

  const nextTree = buildSubSessionTree([...records.values()], { maxDepth: tree.maxDepth });
  return { tree: nextTree, affectedThreadIds: [...affected].sort() };
}
