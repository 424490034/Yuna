import React, { useMemo } from 'react';
import type {
  CallGraphKind,
  CallGraphLayout,
  CallGraphNode,
  CallGraphView,
} from '../utils/callGraph';
import {
  GraphArrowHead,
  GraphCanvas,
  GraphEdgeLayer,
  GraphEdgePath,
  GraphEmpty,
  GraphNode,
  GraphViewport,
} from '../callGraphStyles';

/** 渲染边 */
interface RenderedEdge {
  /** 唯一键 */
  key: string;
  /** 起点 */
  from: string;
  /** 终点 */
  to: string;
  /** 路径 */
  path: string;
  /** 关系说明 */
  label: string;
}

/** 调用图画布属性 */
export interface PluginCallGraphCanvasProps {
  /** 图视图 */
  view: CallGraphView;
  /** 布局结果 */
  layout: CallGraphLayout;
  /** 选中节点 */
  selectedId: string | null;
  /** 节点类型名称 */
  kindLabels: Record<CallGraphKind, string>;
  /** 选择节点 */
  onSelectNode: (node: CallGraphNode) => void;
  /** 空态文本 */
  emptyText: string;
}

/**
 * 插件调用图画布
 * @param props 画布属性
 * @returns 画布元素
 */
export const PluginCallGraphCanvas: React.FC<PluginCallGraphCanvasProps> = ({
  view,
  layout,
  selectedId,
  kindLabels,
  onSelectNode,
  emptyText,
}: PluginCallGraphCanvasProps) => {
  /** 布局索引 */
  const layoutById = useMemo(
    () => new Map(layout.nodes.map((item) => [item.node.id, item])),
    [layout.nodes],
  );

  /** 渲染边路径 */
  const renderedEdges = useMemo<RenderedEdge[]>(() => {
    const result: RenderedEdge[] = [];
    view.edges.forEach((edge) => {
      const from = layoutById.get(edge.from);
      const to = layoutById.get(edge.to);
      if (!from || !to) {
        return;
      }
      const startX = from.x + from.width;
      const startY = from.y + from.height / 2;
      const endX = to.x;
      const endY = to.y + to.height / 2;
      const curve = Math.max(24, (endX - startX) / 2);
      result.push({
        key: `${edge.from}->${edge.to}:${edge.label}`,
        from: edge.from,
        to: edge.to,
        path: `M ${startX} ${startY} C ${startX + curve} ${startY}, ${
          endX - curve
        } ${endY}, ${endX} ${endY}`,
        label: edge.label,
      });
    });
    return result;
  }, [layoutById, view.edges]);

  return (
    <GraphViewport>
      {view.nodes.length === 0 ? (
        <GraphEmpty>{emptyText}</GraphEmpty>
      ) : (
        <GraphCanvas $width={layout.width} $height={layout.height}>
          <GraphEdgeLayer aria-hidden="true">
            <defs>
              <marker
                id="plugin-call-graph-arrow"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <GraphArrowHead d="M 0 0 L 10 5 L 0 10 z" />
              </marker>
            </defs>
            {renderedEdges.map((edge) => (
              <GraphEdgePath
                key={edge.key}
                d={edge.path}
                $active={
                  selectedId !== null &&
                  (edge.from === selectedId || edge.to === selectedId)
                }
                markerEnd="url(#plugin-call-graph-arrow)"
              >
                <title>{edge.label}</title>
              </GraphEdgePath>
            ))}
          </GraphEdgeLayer>
          {layout.nodes.map((item) => {
            const node = item.node;
            const matched = view.matchedIds.includes(node.id);
            const dimmed = view.matchedIds.length > 0 && !matched;
            return (
              <GraphNode
                key={node.id}
                type="button"
                $kind={node.kind}
                $x={item.x}
                $y={item.y}
                $width={item.width}
                $height={item.height}
                $selected={node.id === selectedId}
                $matched={matched}
                $dimmed={dimmed}
                aria-pressed={node.id === selectedId}
                aria-label={`${kindLabels[node.kind]} ${node.label}`}
                title={node.label}
                onClick={() => onSelectNode(node)}
              >
                {node.label}
              </GraphNode>
            );
          })}
        </GraphCanvas>
      )}
    </GraphViewport>
  );
};
