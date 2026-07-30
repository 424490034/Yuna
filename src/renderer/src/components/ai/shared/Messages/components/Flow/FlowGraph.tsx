// info FlowGraph — 消息流可视化画布
// info 基于 React Flow，对齐 cherry-studio 画布行为
// info 支持：缩放/平移、MiniMap、Controls、初始视口根节点居中

import React, { useMemo, useEffect, useRef, useCallback } from 'react';
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  useNodesState,
  useEdgesState,
  useReactFlow,
  type Node,
  type Edge,
  type NodeTypes,
  MarkerType,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';

import { FlowNode } from './FlowNode';
import { FlowLegend } from './FlowLegend';
import {
  buildFlowGraph,
  extractPreview,
  getModelShortLabel,
  inferStatus,
  mapRole,
  isContextBoundaryMessage,
} from './buildFlowGraph';
import { computeLayout, NODE_WIDTH, NODE_HEIGHT } from './flowLayout';
import type { FlowGraphProps, FlowNodeData, EdgeState } from './Flow.types';
import { useAiSharedThemeContext } from '../../../providers/AiSharedThemeProvider';
import { Theme } from '../../../../../../consts/theme';
import * as S from './FlowGraph.styles';

/** 初始缩放 */
const INITIAL_ZOOM = 0.85;
/** 根节点距顶部偏移 */
const ROOT_TOP_OFFSET = 64;
/** 缩放范围 */
const MIN_ZOOM = 0.08;
const MAX_ZOOM = 1.4;

/** 边颜色映射 — 全部使用 AI 独立主题 CSS 变量 */
const EDGE_COLORS: Record<EdgeState, string> = {
  active: 'var(--success)',
  default: 'var(--border-color)',
  inactive: 'var(--muted-foreground)',
  sibling: 'var(--border-color)',
};

/** 边宽度映射 */
const EDGE_WIDTH: Record<EdgeState, number> = {
  active: 2.25,
  default: 1.5,
  inactive: 1.5,
  sibling: 1.5,
};

/** 自定义节点类型映射 */
const nodeTypes: NodeTypes = {
  message: FlowNode,
};

/** 找到焦点节点（最上层 → activePath 优先 → 最左） */
function findFocusNode(nodes: Node[]): Node | null {
  if (nodes.length === 0) return null;
  return nodes.reduce((best, n) => {
    // info 先比较 y（最上层优先）
    if (n.position.y < best.position.y) return n;
    if (n.position.y > best.position.y) return best;
    // info y 相同时优先选 activePath 上的节点
    const bestActive = (best.data as FlowNodeData)?.isActivePath ?? false;
    const nActive = (n.data as FlowNodeData)?.isActivePath ?? false;
    if (nActive && !bestActive) return n;
    if (!nActive && bestActive) return best;
    // info activePath 状态也相同时比 x（最左优先）
    if (n.position.x < best.position.x) return n;
    return best;
  });
}

/** 计算焦点签名（用于视口去重，避免不必要的重置） */
function computeFocusSignature(nodes: Node[], focusNode: Node | null): string {
  if (!focusNode) return '';
  const focusCenterX = focusNode.position.x + NODE_WIDTH / 2;
  return `${nodes.length}:${focusNode.id}:${focusCenterX}:${focusNode.position.y}`;
}

/** FlowGraph 内部组件 - 需要在 ReactFlowProvider 内使用 hooks */
const FlowGraphInner: React.FC<FlowGraphProps> = ({
  messages,
  onNodeClick,
  onNodeContextMenu,
  activeNodeId,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const { setViewport, getViewport } = useReactFlow();

  // info 读取 AI 独立主题上下文，驱动 ReactFlow colorMode
  const { theme } = useAiSharedThemeContext();
  const isDark = theme === Theme.Dark;
  const colorMode = isDark ? 'dark' : 'light';

  // info 构建流图数据（传入 activeNodeId 支持外部高亮）
  const graphData = useMemo(
    () => buildFlowGraph(messages, activeNodeId),
    [messages, activeNodeId],
  );

  // info 消息映射
  const messageMap = useMemo(() => {
    const map = new Map(messages.map((m) => [m.id, m]));
    return map;
  }, [messages]);

  // info 构建 React Flow 节点列表
  const initialNodes = useMemo(() => {
    return graphData.nodeIds
      .map((id) => {
        const msg = messageMap.get(id);
        if (!msg) return null;

        const isActivePath = graphData.activePath.has(id);
        const hasParent = !!msg.metadata?.parentId;
        // info 判断是否为分支中的非活跃节点
        const isInactiveBranch = hasParent && !isActivePath;

        const nodeData: FlowNodeData = {
          messageId: id,
          role: mapRole(msg.role),
          preview: extractPreview(msg),
          modelLabel: getModelShortLabel(
            msg.metadata?.modelId as string | undefined,
          ),
          createdAt: Number(msg.metadata?.createdAt || msg.createdAt || 0),
          status: inferStatus(msg),
          isActivePath,
          isInactiveBranch,
          isContextBoundary: isContextBoundaryMessage(msg),
          isInputDraft: false,
          message: msg,
          onClick: onNodeClick,
        };

        return {
          id,
          type: 'message',
          position: { x: 0, y: 0 },
          data: nodeData,
          style: { width: NODE_WIDTH, height: NODE_HEIGHT },
        } as Node;
      })
      .filter(Boolean) as Node[];
  }, [graphData, messageMap, onNodeClick]);

  // info 构建 React Flow 边列表
  const initialEdges = useMemo(() => {
    return graphData.edges.map((edge, idx) => ({
      id: `edge-${idx}`,
      source: edge.source,
      target: edge.target,
      type: 'smoothstep' as const,
      animated: edge.state === 'active',
      interactionWidth: edge.state === 'active' ? 20 : 12,
      style: {
        stroke: EDGE_COLORS[edge.state],
        strokeWidth: EDGE_WIDTH[edge.state],
        strokeDasharray: edge.state === 'default' ? 'none' : '4 4',
      },
      markerEnd: {
        type: MarkerType.ArrowClosed,
        width: 16,
        height: 16,
        color: EDGE_COLORS[edge.state],
      },
    })) as Edge[];
  }, [graphData]);

  // info dagre 布局
  const { layoutedNodes, layoutedEdges } = useMemo(
    () => computeLayout(initialNodes, initialEdges),
    [initialNodes, initialEdges],
  );

  const [nodes, setNodes, onNodesChange] = useNodesState(layoutedNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(layoutedEdges);

  // info 消息变化时同步 nodes/edges（切换会话/新消息到达）
  useEffect(() => {
    setNodes(layoutedNodes);
    setEdges(layoutedEdges);
  }, [layoutedNodes, layoutedEdges, setNodes, setEdges]);

  // info 焦点签名缓存 — 仅在签名变化时重置视口（避免用户手动平移后被重置）
  const focusSignatureRef = useRef<string>('');

  // info 消息变化时重置视口到焦点节点（带 rAF 轮询 + 签名去重）
  useEffect(() => {
    if (layoutedNodes.length === 0) return;

    const el = containerRef.current;
    if (!el) return;

    // info 计算焦点签名，判断是否需要更新视口
    const focus = findFocusNode(layoutedNodes);
    if (!focus) return;

    const signature = computeFocusSignature(layoutedNodes, focus);
    if (signature === focusSignatureRef.current) return;
    focusSignatureRef.current = signature;

    // info rAF 轮询测量容器宽度（容器可能尚未布局完成）
    let frame = 0;
    const measure = () => {
      const w = el.clientWidth;
      if (w <= 0) {
        // info 容器未就绪，下一帧继续轮询
        frame = window.requestAnimationFrame(measure);
        return;
      }

      const rootCenterX = focus.position.x + NODE_WIDTH / 2;
      const rootY = focus.position.y;

      setViewport({
        x: w / 2 - rootCenterX * INITIAL_ZOOM,
        y: ROOT_TOP_OFFSET - rootY * INITIAL_ZOOM,
        zoom: INITIAL_ZOOM,
      });
    };
    frame = window.requestAnimationFrame(measure);

    return () => cancelAnimationFrame(frame);
  }, [layoutedNodes, setViewport]);

  // info ResizeObserver — 容器尺寸变化时保持根节点居中
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      if (w === 0 || layoutedNodes.length === 0) return;

      const focus = findFocusNode(layoutedNodes);
      if (!focus) return;

      const vp = getViewport();
      // info 仅当缩放级别与初始缩放一致时才重新居中（避免用户手动缩放后被重置）
      if (Math.abs(vp.zoom - INITIAL_ZOOM) < 0.01) {
        const rootCenterX = focus.position.x + NODE_WIDTH / 2;
        setViewport({
          x: w / 2 - rootCenterX * vp.zoom,
          y: vp.y,
          zoom: vp.zoom,
        });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [layoutedNodes, setViewport, getViewport]);

  // info 节点右键回调
  const handleNodeContextMenu = useCallback(
    (event: React.MouseEvent, node: Node) => {
      const data = node.data as unknown as FlowNodeData;
      onNodeContextMenu?.(node.id, data.messageId, event);
    },
    [onNodeContextMenu],
  );

  if (graphData.nodeIds.length === 0) {
    return (
      <S.FlowContainer ref={containerRef}>
        <S.EmptyHint>暂无消息流数据</S.EmptyHint>
      </S.FlowContainer>
    );
  }

  return (
    <S.FlowContainer ref={containerRef}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeContextMenu={
          onNodeContextMenu ? handleNodeContextMenu : undefined
        }
        nodeTypes={nodeTypes}
        minZoom={MIN_ZOOM}
        maxZoom={MAX_ZOOM}
        colorMode={colorMode}
        panOnDrag
        zoomOnDoubleClick={false}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable
        edgesFocusable={false}
        deleteKeyCode={null}
        multiSelectionKeyCode={null}
        selectionKeyCode={null}
        onlyRenderVisibleElements
        proOptions={{ hideAttribution: true }}
        fitView={false}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={16}
          size={1}
          color="var(--border-color)"
        />
        <Controls showInteractive={false} position="bottom-left" />
        <MiniMap
          pannable
          zoomable
          position="bottom-right"
          bgColor="var(--card)"
          maskColor="color-mix(in srgb, var(--background) 72%, transparent)"
          nodeStrokeColor="var(--border-color)"
          nodeBorderRadius={4}
          nodeColor={(node) => {
            const data = node.data as unknown as FlowNodeData;
            if (data.isContextBoundary) return 'var(--muted)';
            if (data.role === 'user') return 'var(--success)';
            if (data.role === 'assistant')
              return 'var(--info, hsl(210 95% 50%))';
            return 'var(--muted)';
          }}
        />
      </ReactFlow>

      {/* 图例 */}
      <FlowLegend />
    </S.FlowContainer>
  );
};

/** FlowGraph 组件 — 包裹 ReactFlowProvider */
export const FlowGraph: React.FC<FlowGraphProps> = (props) => (
  <ReactFlowProvider>
    <FlowGraphInner {...props} />
  </ReactFlowProvider>
);
