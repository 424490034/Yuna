// info Trace 树形结构构建工具 — 辅助函数集合（含原地填充计算字段）
// info 从 TracePage.tsx 拆分（S3 修复：降低主组件文件行数）
// info 包含：扁平 spans → 树形结构、新旧节点合并、start/percent 计算、深度优先查找
// info 注意：updatePercentAndStart 原地修改 node.start/node.percent 计算字段
// info       传入对象应为 getRootSpans 新建的浅拷贝，避免污染 React state
import type { SpanEntity } from '../../../../../../../main/utils/aiRuntime/observability';
import type { TraceNode } from '../types/traceNode';

/**
 * 从扁平 spans 构建树形结构（按 parentId 关联）
 * 根 span 返回，子 span 挂到 parent.children
 */
export function getRootSpans(spanList: SpanEntity[]): TraceNode[] {
  const map: Map<string, TraceNode> = new Map();
  spanList.forEach((span) => {
    map.set(span.id, { ...span, children: [], percent: 100, start: 0 });
  });

  return Array.from(map.values()).filter((span) => {
    if (span.parentId && map.has(span.parentId)) {
      const parent = map.get(span.parentId);
      if (parent) {
        parent.children.push(span);
      }
      return false;
    }
    return true;
  });
}

/**
 * 合并新旧 span 节点（按 id 索引，递归合并 children）
 * 用于轮询场景：旧节点保留展开状态，新节点更新字段
 */
export function mergeTraceNodes(
  oldNodes: TraceNode[],
  newNodes: TraceNode[],
): TraceNode[] {
  const oldMap = new Map(oldNodes.map((n) => [n.id, n]));
  return newNodes.map((newNode) => {
    const oldNode = oldMap.get(newNode.id);
    if (oldNode) {
      const mergedChildren = mergeTraceNodes(oldNode.children, newNode.children);
      return { ...oldNode, ...newNode, children: mergedChildren };
    }
    return newNode;
  });
}

/**
 * 计算 start% 和 percent%（相对根 span 起始/结束时间）
 * 原地修改 node.start / node.percent 字段（仅计算字段，不改动业务数据）
 */
export function updatePercentAndStart(
  nodes: TraceNode[],
  rootStart?: number,
  rootEnd?: number,
): void {
  nodes.forEach((node) => {
    const _rootStart = rootStart || node.startTime;
    const _rootEnd = rootEnd || node.endTime || Date.now();
    const endTime = node.endTime || _rootEnd;
    const usedTime = endTime - node.startTime;
    const duration = _rootEnd - _rootStart;
    node.start = ((node.startTime - _rootStart) * 100) / duration;
    node.percent = duration === 0 ? 0 : (usedTime * 100) / duration;
    if (node.children) {
      updatePercentAndStart(node.children, _rootStart, _rootEnd);
    }
  });
}

/** 按 id 查找节点（深度优先） */
export function findNodeById(
  nodes: TraceNode[],
  id: string,
): TraceNode | null {
  for (const n of nodes) {
    if (n.id === id) return n;
    if (n.children) {
      const found = findNodeById(n.children, id);
      if (found) return found;
    }
  }
  return null;
}
