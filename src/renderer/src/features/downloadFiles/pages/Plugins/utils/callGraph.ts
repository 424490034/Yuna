import type {
  DownloadPluginGraphEdge,
  DownloadPluginGraphNode,
} from '../../../../../../../main/utils/downloadPlugins/external';

/** 调用图节点类型 */
export type CallGraphKind = DownloadPluginGraphNode['kind'];

/** 调用图筛选条件 */
export interface CallGraphFilter {
  /** 搜索词 */
  query?: string;
  /** 节点类型 */
  kind?: CallGraphKind | 'all';
}

/** 调用图节点 */
export type CallGraphNode = DownloadPluginGraphNode;

/** 调用图边 */
export type CallGraphEdge = DownloadPluginGraphEdge;

/** 调用图视图 */
export interface CallGraphView {
  /** 可见节点 */
  nodes: CallGraphNode[];
  /** 可见边 */
  edges: CallGraphEdge[];
  /** 命中搜索词的节点 */
  matchedIds: string[];
}

/** 布局节点 */
export interface CallGraphLayoutNode {
  /** 节点 */
  node: CallGraphNode;
  /** 横坐标 */
  x: number;
  /** 纵坐标 */
  y: number;
  /** 宽度 */
  width: number;
  /** 高度 */
  height: number;
}

/** 布局结果 */
export interface CallGraphLayout {
  /** 画布宽度 */
  width: number;
  /** 画布高度 */
  height: number;
  /** 布局节点 */
  nodes: CallGraphLayoutNode[];
}

/** 布局尺寸 */
export const CALL_GRAPH_METRICS = {
  /** 画布边距 */
  margin: 24,
  /** 节点宽度 */
  nodeWidth: 168,
  /** 节点高度 */
  nodeHeight: 36,
  /** 列间距 */
  columnGap: 96,
  /** 行间距 */
  rowGap: 14,
} as const;

/** 节点列顺序 */
const COLUMN_ORDER: CallGraphKind[] = ['hook', 'plugin', 'rule'];

/**
 * 判断节点是否命中搜索词
 * @param node 节点
 * @param query 小写搜索词
 * @returns 是否命中
 */
const matchesNodeQuery = (node: CallGraphNode, query: string): boolean =>
  node.label.toLowerCase().includes(query) ||
  node.id.toLowerCase().includes(query);

/**
 * 过滤保留节点之间的边
 * @param edges 全部边
 * @param retained 保留节点标识
 * @returns 保留的边
 */
const retainEdges = (
  edges: readonly CallGraphEdge[],
  retained: ReadonlySet<string>,
): CallGraphEdge[] =>
  edges.filter((edge) => retained.has(edge.from) && retained.has(edge.to));

/**
 * 过滤调用图节点与边
 * @param nodes 全部节点
 * @param edges 全部边
 * @param filter 筛选条件
 * @returns 过滤后的视图
 */
export const filterCallGraph = (
  nodes: readonly CallGraphNode[],
  edges: readonly CallGraphEdge[],
  filter: CallGraphFilter = {},
): CallGraphView => {
  const kind = filter.kind ?? 'all';
  const query = filter.query?.trim().toLowerCase() ?? '';
  const byKind = nodes.filter((node) => kind === 'all' || node.kind === kind);
  if (!query) {
    const retained = new Set(byKind.map((node) => node.id));
    return { nodes: byKind, edges: retainEdges(edges, retained), matchedIds: [] };
  }
  const matched = byKind.filter((node) => matchesNodeQuery(node, query));
  if (matched.length === 0) {
    return { nodes: [], edges: [], matchedIds: [] };
  }
  const matchedIds = new Set(matched.map((node) => node.id));
  const visibleIds = new Set(matchedIds);
  edges.forEach((edge) => {
    if (!matchedIds.has(edge.from) && !matchedIds.has(edge.to)) {
      return;
    }
    visibleIds.add(edge.from);
    visibleIds.add(edge.to);
  });
  const visibleNodes = byKind.filter((node) => visibleIds.has(node.id));
  const retained = new Set(visibleNodes.map((node) => node.id));
  return {
    nodes: visibleNodes,
    edges: retainEdges(edges, retained),
    matchedIds: [...matchedIds],
  };
};

/**
 * 计算调用图三列布局
 * @param nodes 可见节点
 * @returns 布局结果
 */
export const layoutCallGraph = (
  nodes: readonly CallGraphNode[],
): CallGraphLayout => {
  const { margin, nodeWidth, nodeHeight, columnGap, rowGap } =
    CALL_GRAPH_METRICS;
  const columns = new Map<CallGraphKind, CallGraphNode[]>(
    COLUMN_ORDER.map((kind) => [kind, []]),
  );
  nodes.forEach((node) => {
    columns.get(node.kind)?.push(node);
  });
  columns.forEach((column) => {
    column.sort(
      (left, right) =>
        left.label.localeCompare(right.label) ||
        left.id.localeCompare(right.id),
    );
  });
  const rowCounts = [...columns.values()].map((column) => column.length);
  const maxRows = Math.max(1, ...rowCounts);
  const width =
    margin * 2 + nodeWidth * COLUMN_ORDER.length + columnGap * (COLUMN_ORDER.length - 1);
  const height = margin * 2 + maxRows * nodeHeight + (maxRows - 1) * rowGap;
  const layoutNodes: CallGraphLayoutNode[] = [];
  COLUMN_ORDER.forEach((kind, columnIndex) => {
    const x = margin + columnIndex * (nodeWidth + columnGap);
    const column = columns.get(kind) ?? [];
    column.forEach((node, rowIndex) => {
      layoutNodes.push({
        node,
        x,
        y: margin + rowIndex * (nodeHeight + rowGap),
        width: nodeWidth,
        height: nodeHeight,
      });
    });
  });
  return { width, height, nodes: layoutNodes };
};

/**
 * 收集节点与直接邻居的标识
 * @param nodeId 节点标识
 * @param edges 可见边
 * @returns 相关节点标识
 */
export const collectRelatedNodeIds = (
  nodeId: string | null,
  edges: readonly CallGraphEdge[],
): Set<string> => {
  const related = new Set<string>();
  if (!nodeId) {
    return related;
  }
  related.add(nodeId);
  edges.forEach((edge) => {
    if (edge.from === nodeId) {
      related.add(edge.to);
    }
    if (edge.to === nodeId) {
      related.add(edge.from);
    }
  });
  return related;
};

/**
 * 从插件节点标识解析插件标识
 * @param nodeId 节点标识
 * @returns 插件标识或空
 */
export const resolvePluginIdFromNode = (nodeId: string | null): string | null => {
  if (!nodeId?.startsWith('plugin:')) {
    return null;
  }
  return nodeId.slice('plugin:'.length) || null;
};
