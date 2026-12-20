/**
 * 子会话树核心
 *
 * 口径：
 * - 按 parentThreadId 构建树，根深度为 0；
 * - 构建时校验重复、缺失父节点、自引用、循环与深度上限；
 * - 提供导航信息与后代收集，不绑定任何 UI 或落盘实现。
 */

import { Deque } from '@deepseek-ai/dsh-deque';
import {
  SubSessionTreeError,
  type BuildSubSessionTreeOptions,
  type SubSessionNavigation,
  type SubSessionRecord,
  type SubSessionTree,
  type SubSessionTreeNode,
} from './subSessionTreeTypes';

/** 默认最大深度（根为 0） */
export const DEFAULT_SUB_SESSION_MAX_DEPTH = 8;

/** 校验会话 id */
function requireThreadId(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new SubSessionTreeError('INVALID_THREAD_ID', '子会话缺少有效线程 id');
  }
  if (value === '__proto__' || value === 'constructor' || value === 'prototype') {
    throw new SubSessionTreeError('INVALID_THREAD_ID', `子会话线程 id 非法：${value}`, value);
  }
  return value;
}

/** 建立会话索引并校验父子引用 */
function indexRecords(records: readonly SubSessionRecord[]): Map<string, SubSessionRecord> {
  const index = new Map<string, SubSessionRecord>();
  for (const record of records) {
    const threadId = requireThreadId(record.threadId);
    if (index.has(threadId)) {
      throw new SubSessionTreeError('DUPLICATE_THREAD', `子会话 id 重复：${threadId}`, threadId);
    }
    index.set(threadId, record);
  }
  for (const record of index.values()) {
    const parentThreadId = record.parentThreadId ?? null;
    if (parentThreadId === null) continue;
    if (parentThreadId === record.threadId) {
      throw new SubSessionTreeError('SELF_PARENT', `子会话不能以自身为父：${record.threadId}`, record.threadId);
    }
    if (!index.has(parentThreadId)) {
      throw new SubSessionTreeError(
        'MISSING_PARENT',
        `子会话父节点不存在：${record.threadId} -> ${parentThreadId}`,
        record.threadId,
      );
    }
  }
  return index;
}

/** 收集子节点索引（每个列表稳定排序） */
function indexChildren(records: Map<string, SubSessionRecord>): Map<string, string[]> {
  const children = new Map<string, string[]>();
  for (const record of records.values()) {
    const parentThreadId = record.parentThreadId ?? null;
    if (parentThreadId === null) continue;
    const list = children.get(parentThreadId) ?? [];
    list.push(record.threadId);
    children.set(parentThreadId, list);
  }
  for (const list of children.values()) list.sort();
  return children;
}

/** 构建子会话树（校验循环与深度上限） */
export function buildSubSessionTree(
  records: readonly SubSessionRecord[],
  options: BuildSubSessionTreeOptions = {},
): SubSessionTree {
  const maxDepth = options.maxDepth ?? DEFAULT_SUB_SESSION_MAX_DEPTH;
  if (!Number.isInteger(maxDepth) || maxDepth < 0) {
    throw new SubSessionTreeError('DEPTH_EXCEEDED', `子会话深度上限非法：${String(maxDepth)}`);
  }
  const recordIndex = indexRecords(records);
  const childIndex = indexChildren(recordIndex);
  const roots = [...recordIndex.values()]
    .filter((record) => (record.parentThreadId ?? null) === null)
    .map((record) => record.threadId)
    .sort();

  const nodes: SubSessionTreeNode[] = [];
  const visited = new Set<string>();
  const stack = roots.map((threadId) => ({ threadId, depth: 0 })).reverse();
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) break;
    if (visited.has(current.threadId)) continue;
    if (current.depth > maxDepth) {
      throw new SubSessionTreeError(
        'DEPTH_EXCEEDED',
        `子会话超过深度上限 ${maxDepth}：${current.threadId}`,
        current.threadId,
      );
    }
    visited.add(current.threadId);
    const record = recordIndex.get(current.threadId);
    if (!record) continue;
    const childThreadIds = childIndex.get(current.threadId) ?? [];
    nodes.push({
      ...record,
      parentThreadId: record.parentThreadId ?? null,
      status: record.status ?? 'active',
      depth: current.depth,
      childThreadIds: [...childThreadIds],
    });
    for (let index = childThreadIds.length - 1; index >= 0; index -= 1) {
      stack.push({ threadId: childThreadIds[index], depth: current.depth + 1 });
    }
  }

  if (visited.size !== recordIndex.size) {
    const cycleEntry = [...recordIndex.keys()].find((threadId) => !visited.has(threadId));
    throw new SubSessionTreeError(
      'CYCLE_DETECTED',
      `子会话父子关系存在循环：${cycleEntry ?? 'unknown'}`,
      cycleEntry,
    );
  }

  const actualMaxDepth = nodes.reduce((max, node) => Math.max(max, node.depth), 0);
  const nodeIndex = Object.fromEntries(nodes.map((node) => [node.threadId, node])) as Record<
    string,
    SubSessionTreeNode
  >;
  return { roots, nodes: nodeIndex, maxDepth: actualMaxDepth };
}

/** 读取节点或报告缺失 */
function requireNode(tree: SubSessionTree, threadId: string): SubSessionTreeNode {
  const node = tree.nodes[threadId];
  if (!node) {
    throw new SubSessionTreeError('MISSING_THREAD', `子会话不存在：${threadId}`, threadId);
  }
  return node;
}

/** 收集指定会话的全部后代（不含自身，稳定排序） */
export function collectSubSessionDescendants(tree: SubSessionTree, rootThreadId: string): string[] {
  const root = requireNode(tree, rootThreadId);
  const collected = new Set<string>();
  const queue = new Deque<string>();
  for (const childThreadId of root.childThreadIds) {
    queue.pushBack(childThreadId);
  }
  while (queue.size > 0) {
    const threadId = queue.popFront();
    if (!threadId || collected.has(threadId)) continue;
    collected.add(threadId);
    const node = tree.nodes[threadId];
    if (node) {
      for (const childThreadId of node.childThreadIds) {
        queue.pushBack(childThreadId);
      }
    }
  }
  return [...collected].sort();
}

/** 生成导航信息（祖先、子节点、兄弟与根） */
export function getSubSessionNavigation(
  tree: SubSessionTree,
  threadId: string,
): SubSessionNavigation {
  const current = requireNode(tree, threadId);
  const ancestors: string[] = [];
  const guard = new Set<string>([threadId]);
  let cursor = current.parentThreadId;
  while (cursor) {
    if (guard.has(cursor)) break;
    guard.add(cursor);
    ancestors.unshift(cursor);
    cursor = tree.nodes[cursor]?.parentThreadId ?? null;
  }
  const siblings = current.parentThreadId
    ? (tree.nodes[current.parentThreadId]?.childThreadIds ?? []).filter((id) => id !== threadId)
    : tree.roots.filter((id) => id !== threadId);
  return {
    current,
    ancestors,
    children: [...current.childThreadIds],
    siblings: [...siblings].sort(),
    rootId: ancestors[0] ?? threadId,
  };
}

export { SubSessionTreeError };
