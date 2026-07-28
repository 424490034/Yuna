// info FlowGraph 组件 — 消息流可视化有向图
// info 将消息链、分支、工具调用链渲染为 SVG 有向图

import React, { useMemo, useCallback } from 'react';
import { buildFlowGraph } from './buildFlowGraph';
import { computeLayout } from './flowLayout';
import type { FlowGraphProps } from './Flow.types';
import {
  FlowContainer,
  FlowSvg,
  NodeRect,
  NodeLabel,
  NodeSubtitle,
  EdgePath,
  EdgeLabel,
  EmptyHint,
} from './FlowGraph.styles';

/** 节点类型映射到显示名称 */
const TYPE_LABELS: Record<string, string> = {
  message: '消息',
  'tool-call': '工具调用',
  'tool-result': '工具结果',
  'agent-task': 'Agent 任务',
  error: '错误',
};

/** FlowGraph 组件 — 消息流可视化 */
export const FlowGraph: React.FC<FlowGraphProps> = ({
  messages,
  onNodeClick,
  activeNodeId,
  readonly = false,
  maxNodes = 50,
}) => {
  // info 构建流图数据
  const graphData = useMemo(() => {
    const limited = messages.slice(-maxNodes);
    return buildFlowGraph(limited);
  }, [messages, maxNodes]);

  // info 计算布局
  const layout = useMemo(() => computeLayout(graphData), [graphData]);

  // info 节点点击
  const handleNodeClick = useCallback(
    (nodeId: string, messageId: string) => {
      if (readonly) return;
      onNodeClick?.(nodeId, messageId);
    },
    [onNodeClick, readonly],
  );

  if (graphData.nodes.length === 0) {
    return (
      <FlowContainer>
        <EmptyHint>暂无消息流数据</EmptyHint>
      </FlowContainer>
    );
  }

  return (
    <FlowContainer>
      <FlowSvg
        width={layout.canvasWidth}
        height={layout.canvasHeight}
        viewBox={`0 0 ${layout.canvasWidth} ${layout.canvasHeight}`}
        aria-label="消息流图"
      >
        {/* info 箭头定义 */}
        <defs>
          <marker
            id="arrowhead"
            markerWidth="10"
            markerHeight="7"
            refX="10"
            refY="3.5"
            orient="auto"
          >
            <polygon points="0 0, 10 3.5, 0 7" fill="var(--border-color)" />
          </marker>
          <marker
            id="arrowhead-branch"
            markerWidth="10"
            markerHeight="7"
            refX="10"
            refY="3.5"
            orient="auto"
          >
            <polygon points="0 0, 10 3.5, 0 7" fill="var(--border-color)" />
          </marker>
        </defs>

        {/* info 渲染边 */}
        {layout.edges.map((edge, idx) => {
          const d = edge.pathPoints
            .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`)
            .join(' ');

          const markerEnd = edge.type === 'branch' ? 'url(#arrowhead-branch)' : 'url(#arrowhead)';

          return (
            <g key={`edge-${idx}`}>
              <EdgePath
                $type={edge.type}
                d={d}
                markerEnd={markerEnd}
              />
              {edge.label && edge.pathPoints.length >= 2 && (
                <EdgeLabel
                  x={(edge.pathPoints[0].x + edge.pathPoints[edge.pathPoints.length - 1].x) / 2}
                  y={(edge.pathPoints[0].y + edge.pathPoints[edge.pathPoints.length - 1].y) / 2 - 8}
                >
                  {edge.label}
                </EdgeLabel>
              )}
            </g>
          );
        })}

        {/* info 渲染节点 */}
        {layout.nodes.map((node) => {
          const isActive = node.id === activeNodeId;
          const centerX = node.x + node.width / 2;
          const labelY = node.y + node.height / 2 - 4;
          const subtitleY = node.y + node.height / 2 + 10;

          return (
            <g
              key={node.id}
              onClick={() => handleNodeClick(node.id, node.messageId)}
              style={{ cursor: readonly ? 'default' : 'pointer' }}
            >
              <NodeRect
                $type={node.type}
                $active={isActive}
                $status={node.status}
                x={node.x}
                y={node.y}
                width={node.width}
                height={node.height}
              />
              <NodeLabel x={centerX} y={labelY}>
                {node.label || TYPE_LABELS[node.type] || node.type}
              </NodeLabel>
              {node.subtitle && (
                <NodeSubtitle x={centerX} y={subtitleY}>
                  {node.subtitle}
                </NodeSubtitle>
              )}
            </g>
          );
        })}
      </FlowSvg>
    </FlowContainer>
  );
};