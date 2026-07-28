// info flowLayout — 消息流图自动布局算法
// info 基于层级深度进行树形布局，同层节点均匀分布

import type { FlowGraphData, FlowNode, LayoutNode, LayoutEdge } from './Flow.types';

/** 节点尺寸常量 */
const NODE_WIDTH = 160;
const NODE_HEIGHT = 48;
const LEVEL_HEIGHT = 80;       // 层间距
const NODE_GAP = 20;           // 节点间距
const PADDING = 40;            // 画布内边距

/** 计算布局后的节点和边 */
export function computeLayout(graph: FlowGraphData): {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  canvasWidth: number;
  canvasHeight: number;
} {
  // info 1. 按深度分组
  const depthGroups = new Map<number, FlowNode[]>();
  for (const node of graph.nodes) {
    if (!depthGroups.has(node.depth)) {
      depthGroups.set(node.depth, []);
    }
    depthGroups.get(node.depth)!.push(node);
  }

  // info 2. 计算每层节点位置
  const layoutNodes: LayoutNode[] = [];
  const maxDepth = Math.max(0, ...graph.nodes.map((n) => n.depth));

  for (const [depth, nodesAtDepth] of depthGroups) {
    const totalWidth = nodesAtDepth.length * NODE_WIDTH + (nodesAtDepth.length - 1) * NODE_GAP;
    let startX = PADDING;

    // info 居中布局
    if (maxDepth === 0) {
      startX = PADDING;
    } else {
      startX = Math.max(PADDING, (maxDepth * (NODE_WIDTH + NODE_GAP) - totalWidth) / 2 + PADDING);
    }

    for (const node of nodesAtDepth) {
      layoutNodes.push({
        ...node,
        x: startX,
        y: PADDING + depth * LEVEL_HEIGHT,
        width: NODE_WIDTH,
        height: NODE_HEIGHT,
      });
      startX += NODE_WIDTH + NODE_GAP;
    }
  }

  // info 3. 计算边路径（折线连接）
  const layoutEdges: LayoutEdge[] = [];
  const nodeMap = new Map(layoutNodes.map((n) => [n.id, n]));

  for (const edge of graph.edges) {
    const source = nodeMap.get(edge.sourceId);
    const target = nodeMap.get(edge.targetId);
    if (!source || !target) continue;

    const pathPoints = [
      { x: source.x + source.width / 2, y: source.y + source.height },
      { x: source.x + source.width / 2, y: (source.y + source.height + target.y) / 2 },
      { x: target.x + target.width / 2, y: (source.y + source.height + target.y) / 2 },
      { x: target.x + target.width / 2, y: target.y },
    ];

    layoutEdges.push({
      ...edge,
      pathPoints,
    });
  }

  // info 4. 计算画布尺寸
  const maxX = Math.max(PADDING, ...layoutNodes.map((n) => n.x + n.width + PADDING));
  const maxY = Math.max(PADDING, ...layoutNodes.map((n) => n.y + n.height + PADDING));

  return {
    nodes: layoutNodes,
    edges: layoutEdges,
    canvasWidth: maxX,
    canvasHeight: maxY,
  };
}