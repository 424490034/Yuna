/**
 * DAG算法工具函数
 * 参照CrewAI的Process模式和LangGraph的图编排
 * 包含拓扑排序、循环检测、并行分组等算法
 */
import type { DAGNode, DAGEdge, DAGGraph } from '../types/orchestration';
import { countTokens } from './tokenCounter';

/* 拓扑排序结果 */
interface TopologicalResult {
  /* 排序结果 */
  order: string[];
  /* 是否存在循环 */
  hasCycle: boolean;
  /* 被移除的循环边 */
  removedEdges: DAGEdge[];
}

/**
 * Kahn算法拓扑排序，同时检测循环依赖
 * 参照LangGraph的图编排算法
 */
export function topologicalSort(
  nodes: Map<string, DAGNode>,
  edges: DAGEdge[],
): TopologicalResult {
  const removedEdges: DAGEdge[] = [];
  const inDegreeMap = new Map<string, number>();
  const adjacencyList = new Map<string, string[]>();

  /* 初始化入度和邻接表 */
  for (const [id] of nodes) {
    inDegreeMap.set(id, 0);
    adjacencyList.set(id, []);
  }

  /* 计算入度 */
  for (const edge of edges) {
    if (edge.isRemoved) continue;
    adjacencyList.get(edge.from)?.push(edge.to);
    const current = inDegreeMap.get(edge.to) ?? 0;
    inDegreeMap.set(edge.to, current + 1);
  }

  /* 入度为0的节点入队 */
  const queue: string[] = [];
  for (const [id, degree] of inDegreeMap) {
    if (degree === 0) queue.push(id);
  }

  const order: string[] = [];
  while (queue.length > 0) {
    const current = queue.shift()!;
    order.push(current);
    for (const neighbor of adjacencyList.get(current) ?? []) {
      const newDegree = (inDegreeMap.get(neighbor) ?? 1) - 1;
      inDegreeMap.set(neighbor, newDegree);
      if (newDegree === 0) queue.push(neighbor);
    }
  }

  /* 检测循环 */
  const hasCycle = order.length < nodes.size;
  if (hasCycle) {
    const remaining = new Set<string>();
    for (const [id, degree] of inDegreeMap) {
      if (degree > 0) remaining.add(id);
    }
    for (const edge of edges) {
      if (remaining.has(edge.from) && remaining.has(edge.to) && edge.dependencyType === 'soft') {
        removedEdges.push({ ...edge, isRemoved: true });
      }
    }
  }

  return { order, hasCycle, removedEdges };
}

/**
 * 从DAG节点和边构建并行分组
 * 同一层级的节点可以并行执行
 */
export function buildParallelGroups(
  nodes: Map<string, DAGNode>,
  edges: DAGEdge[],
): string[][] {
  const levels = new Map<string, number>();
  const inDegreeMap = new Map<string, number>();

  for (const [id] of nodes) {
    inDegreeMap.set(id, 0);
    levels.set(id, 0);
  }

  for (const edge of edges) {
    if (edge.isRemoved) continue;
    inDegreeMap.set(edge.to, (inDegreeMap.get(edge.to) ?? 0) + 1);
  }

  /* BFS计算层级 */
  const queue: string[] = [];
  for (const [id, degree] of inDegreeMap) {
    if (degree === 0) queue.push(id);
  }

  while (queue.length > 0) {
    const current = queue.shift()!;
    const currentLevel = levels.get(current) ?? 0;
    const node = nodes.get(current);
    if (!node) continue;

    for (const depId of node.dependencies) {
      const depLevel = levels.get(depId) ?? 0;
      levels.set(current, Math.max(currentLevel, depLevel + 1));
      const newDegree = (inDegreeMap.get(current) ?? 1) - 1;
      inDegreeMap.set(current, newDegree);
      if (newDegree === 0) queue.push(current);
    }
  }

  /* 按层级分组 */
  const groupMap = new Map<number, string[]>();
  for (const [id, level] of levels) {
    const group = groupMap.get(level) ?? [];
    group.push(id);
    groupMap.set(level, group);
  }

  return Array.from(groupMap.values());
}

/**
 * 计算文本的Token数量
 * 使用gpt-tokenizer的BPE词表精确计算，替代字符级估算
 * @param text 待计算文本
 * @param _modelType 已废弃参数，保留兼容性
 * @returns Token数量
 */
export function estimateTokens(
  text: string,
  _modelType?: 'gpt' | 'claude' | 'general',
): number {
  return countTokens(text);
}

/**
 * 按优先级裁剪上下文，控制在Token预算内
 * 参照agents-uni/chat的ContextManager
 */
export function pruneContextByPriority<T extends { tokenCount: number; isDirectDependency: boolean }>(
  items: T[],
  budget: number,
  baseTokens: number,
): T[] {
  let usedTokens = baseTokens;
  const sorted = [...items].sort((a, b) => {
    if (a.isDirectDependency !== b.isDirectDependency) {
      return a.isDirectDependency ? -1 : 1;
    }
    return 0;
  });

  const pruned: T[] = [];
  for (const item of sorted) {
    if (usedTokens + item.tokenCount <= budget) {
      pruned.push(item);
      usedTokens += item.tokenCount;
    } else if (item.isDirectDependency) {
      pruned.push(item);
      usedTokens += item.tokenCount;
      break;
    }
  }

  return pruned;
}

/**
 * 从DAGGraph构建可序列化的快照
 */
export function dagToSnapshot(dag: DAGGraph) {
  return {
    nodes: Array.from(dag.nodes.values()).map((n) => ({
      subTaskId: n.subTaskId,
      title: n.title,
      roleId: n.roleId,
      dependencies: n.dependencies,
      topologicalLevel: n.topologicalLevel,
    })),
    topologicalOrder: dag.topologicalOrder,
    parallelGroups: dag.parallelGroups,
    hasCycle: dag.hasCycle,
  };
}

/**
 * 可变DAG操作：移除失败节点并解锁下游
 * 参照LangGraph的条件边和动态图修改
 * @param nodes DAG节点Map
 * @param edges DAG边列表
 * @param failedNodeId 失败的节点ID
 * @returns 被解锁的节点ID列表
 */
export function removeNodeAndUnlockDownstream(
  nodes: Map<string, DAGNode>,
  edges: DAGEdge[],
  failedNodeId: string,
): string[] {
  const unlocked: string[] = [];

  /* 找到失败节点的所有后继 */
  const successors = edges
    .filter((e) => e.from === failedNodeId && !e.isRemoved)
    .map((e) => e.to);

  /* 标记失败节点的所有出边为已移除 */
  for (const edge of edges) {
    if (edge.from === failedNodeId) {
      edge.isRemoved = true;
    }
  }

  /* 检查后继节点是否所有依赖都已完成/移除 */
  for (const successorId of successors) {
    const successor = nodes.get(successorId);
    if (!successor) continue;

    /* 检查该后继的所有入边是否都已移除或源节点已完成 */
    const incomingEdges = edges.filter(
      (e) => e.to === successorId && !e.isRemoved,
    );
    const allDepsResolved = incomingEdges.every((e) => {
      const sourceNode = nodes.get(e.from);
      return !sourceNode || sourceNode.status === 'completed';
    });

    if (allDepsResolved && successor.status === 'pending') {
      successor.status = 'ready';
      unlocked.push(successorId);
    }
  }

  /* 从节点Map中移除失败节点 */
  nodes.delete(failedNodeId);

  return unlocked;
}

/**
 * 可变DAG操作：合并重编排结果
 * 参照CrewAI Planning Agent的动态重编排
 * @param nodes 现有DAG节点Map
 * @param edges 现有DAG边列表
 * @param newSubTasks 新的子任务列表
 * @param existingCompletedIds 已完成的子任务ID集合
 */
export function mergeReplannedSubTasks(
  nodes: Map<string, DAGNode>,
  edges: DAGEdge[],
  newSubTasks: Array<{
    id: string;
    title: string;
    description: string;
    assignedAgent: string;
    dependencies: string[];
    order: number;
  }>,
  existingCompletedIds: Set<string>,
): void {
  /* 添加新子任务节点 */
  for (const subTask of newSubTasks) {
    /* 跳过已完成的子任务 */
    if (existingCompletedIds.has(subTask.id)) continue;
    /* 跳过已存在的节点 */
    if (nodes.has(subTask.id)) continue;

    nodes.set(subTask.id, {
      subTaskId: subTask.id,
      title: subTask.title,
      roleId: subTask.assignedAgent,
      agentId: null,
      dependencies: subTask.dependencies,
      inDegree: subTask.dependencies.length,
      topologicalLevel: 0,
      status: 'pending',
    });
  }

  /* 重建边：基于新子任务的依赖关系 */
  for (const subTask of newSubTasks) {
    if (existingCompletedIds.has(subTask.id)) continue;

    for (const depId of subTask.dependencies) {
      /* 只添加源节点存在的边 */
      if (nodes.has(depId)) {
        const existingEdge = edges.find(
          (e) => e.from === depId && e.to === subTask.id,
        );
        if (!existingEdge) {
          edges.push({
            from: depId,
            to: subTask.id,
            dependencyType: 'hard',
            isRemoved: false,
          });
        }
      }
    }
  }

  /* 重新计算拓扑层级 */
  const result = topologicalSort(nodes, edges);
  for (const [id, node] of nodes) {
    const level = result.order.indexOf(id);
    if (level >= 0) {
      node.topologicalLevel = level;
    }
  }
}

/**
 * 多策略上下文注入：滑动窗口选择
 * 参照agents-uni/chat的ContextManager滑动窗口
 * @param results 所有已完成的子任务结果
 * @param windowSize 窗口大小（保留最近N个结果）
 * @returns 选中的结果列表
 */
export function selectContextBySlidingWindow<T extends { completedAt: number }>(
  results: T[],
  windowSize: number = 5,
): T[] {
  return [...results]
    .sort((a, b) => b.completedAt - a.completedAt)
    .slice(0, windowSize);
}

/**
 * 多策略上下文注入：Token预算控制
 * 参照agents-uni/chat的ContextManager Token预算
 * @param results 所有已完成的子任务结果
 * @param maxTokens 最大Token预算
 * @param directDepIds 直接依赖的子任务ID集合
 * @returns 选中的结果列表
 */
export function selectContextByTokenBudget<T extends {
  subTaskId: string;
  content: string;
  completedAt: number;
}>(
  results: T[],
  maxTokens: number = 4000,
  directDepIds: Set<string> = new Set(),
): T[] {
  let usedTokens = 0;
  const selected: T[] = [];

  /* 优先注入直接依赖的结果 */
  const directDeps = results.filter((r) => directDepIds.has(r.subTaskId));
  const others = results.filter((r) => !directDepIds.has(r.subTaskId));

  for (const result of directDeps) {
    const tokens = estimateTokens(result.content);
    if (usedTokens + tokens > maxTokens * 1.2) break;
    selected.push(result);
    usedTokens += tokens;
  }

  /* 剩余预算注入其他结果 */
  for (const result of others) {
    const tokens = estimateTokens(result.content);
    if (usedTokens + tokens > maxTokens) break;
    selected.push(result);
    usedTokens += tokens;
  }

  return selected;
}

/**
 * 多策略上下文注入：摘要模式
 * 参照agentUniverse的Express阶段
 * @param results 所有已完成的子任务结果
 * @param maxChars 每个结果的最大字符数
 * @returns 截断后的结果列表
 */
export function selectContextBySummary<T extends {
  content: string;
}>(
  results: T[],
  maxChars: number = 1000,
): Array<T & { truncated: boolean }> {
  return results.map((result) => ({
    ...result,
    content: result.content.length > maxChars
      ? result.content.slice(0, maxChars) + '\n...(已截断)'
      : result.content,
    truncated: result.content.length > maxChars,
  }));
}
