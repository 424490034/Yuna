// info flowLayout - 消息流图自动布局算法
// info 使用 dagre 进行 TB（自上而下）分层布局
// info 对齐 cherry-studio 布局参数 + 同层节点按 createdAt 排序

import dagre from '@dagrejs/dagre';
import type { Edge, Node } from '@xyflow/react';
import type { FlowNodeData } from './Flow.types';

/** 节点固定尺寸（对齐 cherry-studio） */
export const NODE_WIDTH = 220;
export const NODE_HEIGHT = 112;

/** dagre 布局参数 */
const GRAPH_SPACING = {
  /** 同层节点间距 */
  nodesep: 56,
  /** 层间距 */
  ranksep: 96,
  /** 边间距 */
  edgesep: 24,
  /** 水平边距 */
  marginx: 24,
  /** 垂直边距 */
  marginy: 24,
};

/** dagre 方向 */
const RANK_DIR = 'TB' as const;

/** 获取节点的 createdAt 时间戳（用于同层排序） */
function getNodeCreatedAt(node: Node): number {
  const data = node.data as unknown as FlowNodeData | undefined;
  return data?.createdAt ?? 0;
}

/**
 * 使用 dagre 计算布局位置
 * 同层兄弟节点按 createdAt 时间排序，确保时间顺序正确
 * @param nodes React Flow 节点列表（已含 data）
 * @param edges React Flow 边列表
 * @returns 布局后的节点列表（含 position）
 */
export function computeLayout(
  nodes: Node[],
  edges: Edge[],
): { layoutedNodes: Node[]; layoutedEdges: Edge[]; width: number; height: number } {
  const g = new dagre.graphlib.Graph();

  // info 设置图配置
  g.setGraph({
    rankdir: RANK_DIR,
    nodesep: GRAPH_SPACING.nodesep,
    ranksep: GRAPH_SPACING.ranksep,
    edgesep: GRAPH_SPACING.edgesep,
    marginx: GRAPH_SPACING.marginx,
    marginy: GRAPH_SPACING.marginy,
  });

  // info 默认边标签
  g.setDefaultEdgeLabel(() => ({}));

  // info 添加节点
  for (const node of nodes) {
    g.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  }

  // info 添加边 - 按 createdAt 排序同一父节点的子节点
  // info 构建 parent->children 映射，按时间排序后再添加边
  const edgesBySource = new Map<string, Edge[]>();
  for (const edge of edges) {
    if (!edgesBySource.has(edge.source)) {
      edgesBySource.set(edge.source, []);
    }
    edgesBySource.get(edge.source)!.push(edge);
  }

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  for (const [, siblingEdges] of edgesBySource) {
    // info 同层兄弟按目标节点的 createdAt 排序
    siblingEdges.sort((a, b) => {
      const nodeA = nodeMap.get(a.target);
      const nodeB = nodeMap.get(b.target);
      const timeA = nodeA ? getNodeCreatedAt(nodeA) : 0;
      const timeB = nodeB ? getNodeCreatedAt(nodeB) : 0;
      if (timeA !== timeB) return timeA - timeB;
      // info 时间相同则按 id 排序（稳定排序）
      return a.target.localeCompare(b.target);
    });
  }

  // info 按排序后的顺序添加边（dagre 会按添加顺序处理同层排序）
  for (const [, siblingEdges] of edgesBySource) {
    for (const edge of siblingEdges) {
      g.setEdge(edge.source, edge.target);
    }
  }

  // info 执行布局
  dagre.layout(g);

  // info 提取布局后的节点位置
  const layoutedNodes = nodes.map((node) => {
    const positioned = g.node(node.id);
    return {
      ...node,
      position: {
        x: positioned.x - NODE_WIDTH / 2,
        y: positioned.y - NODE_HEIGHT / 2,
      },
      // info 目标节点尺寸
      style: { ...node.style, width: NODE_WIDTH, height: NODE_HEIGHT },
    };
  });

  // info 计算画布总尺寸
  const graphObj = g.graph();
  const width = graphObj.width || 0;
  const height = graphObj.height || 0;

  return { layoutedNodes, layoutedEdges: edges, width, height };
}
