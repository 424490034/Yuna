// info FlowNode — 流图节点组件
// info 富信息卡片：角色徽标 + 模型名 + 预览文本 + 状态点 + 时间戳
// info 支持 Popover hover 预览（300ms 延迟打开，120ms 延迟关闭）

import React, { memo, useRef, useCallback, useEffect } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { Popover } from 'antd';
import * as S from './FlowNode.styles';
import type { FlowNodeData, NodeStatus } from './Flow.types';
import type { YuanUIMessage } from '../../../types/message';

/** 角色对应的中文标签 */
const ROLE_LABELS: Record<string, string> = {
  user: '用户',
  assistant: '助手',
  system: '系统',
  tool: '工具',
};

/** 状态对应的中文标签 */
const STATUS_LABELS: Record<NodeStatus, string> = {
  pending: '等待中',
  streaming: '生成中',
  success: '已完成',
  error: '出错',
  paused: '已暂停',
};

/** Popover 打开延迟（ms） */
const POPOVER_OPEN_DELAY = 0.3;
/** Popover 关闭延迟（ms） */
const POPOVER_CLOSE_DELAY = 0.12;

/** 格式化时间戳 */
function formatTime(ts: number): string {
  if (!ts) return '';
  const d = new Date(ts);
  const M = String(d.getMonth() + 1).padStart(2, '0');
  const D = String(d.getDate()).padStart(2, '0');
  const h = String(d.getHours()).padStart(2, '0');
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${M}/${D} ${h}:${m}`;
}

/** 提取完整消息文本（用于 hover 预览，不截断） */
function extractFullText(message?: YuanUIMessage): string {
  if (!message) return '(空消息)';
  const textParts = message.parts.filter((p) => p.type === 'text');
  const text = textParts.map((p) => ('text' in p ? p.text : '')).join('');
  if (text) return text;

  // info 无文本时尝试工具调用名称
  const toolParts = message.parts.filter((p) => p.type === 'tool-call');
  if (toolParts.length > 0) {
    const names = toolParts
      .map((p) => ('toolName' in p ? p.toolName : ''))
      .filter(Boolean)
      .join(', ');
    return `[工具调用: ${names}]`;
  }

  return message.content || '(空消息)';
}

/** FlowNode 节点组件 */
export const FlowNode = memo(({ data, selected }: NodeProps) => {
  const nodeData = data as FlowNodeData;

  // info Popover 开关状态
  const [open, setOpen] = React.useState(false);
  // info 防止 hover 期间重复触发
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    nodeData.onClick?.(nodeData.messageId, nodeData.messageId);
  };

  // info 鼠标进入节点 — 延迟打开预览
  const handleMouseEnter = useCallback(() => {
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = setTimeout(
      () => setOpen(true),
      POPOVER_OPEN_DELAY * 1000,
    );
  }, []);

  // info 鼠标离开节点 — 延迟关闭预览
  const handleMouseLeave = useCallback(() => {
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = setTimeout(
      () => setOpen(false),
      POPOVER_CLOSE_DELAY * 1000,
    );
  }, []);

  // info 组件卸载时清理 hover 定时器（避免 setState on unmounted）
  useEffect(() => {
    return () => {
      if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    };
  }, []);

  // info context boundary 和 draft 节点不触发预览
  const enablePreview = !nodeData.isContextBoundary && !nodeData.isInputDraft;

  // info Popover 内容
  const popoverContent = (
    <S.PreviewContainer>
      <S.PreviewHeader>
        <S.PreviewRole $role={nodeData.role}>
          {nodeData.isContextBoundary ? '新上下文' : ROLE_LABELS[nodeData.role]}
        </S.PreviewRole>
        {nodeData.modelLabel && (
          <S.PreviewModel>{nodeData.modelLabel}</S.PreviewModel>
        )}
        <S.PreviewStatus>
          <S.StatusDot $status={nodeData.status} />
          <span>{STATUS_LABELS[nodeData.status]}</span>
        </S.PreviewStatus>
        {nodeData.createdAt > 0 && (
          <S.PreviewTime>{formatTime(nodeData.createdAt)}</S.PreviewTime>
        )}
      </S.PreviewHeader>
      <S.PreviewBody>{extractFullText(nodeData.message)}</S.PreviewBody>
    </S.PreviewContainer>
  );

  const card = (
    <S.NodeCard
      $role={nodeData.role}
      $isActivePath={nodeData.isActivePath}
      $isInactiveBranch={nodeData.isInactiveBranch}
      $isContextBoundary={nodeData.isContextBoundary}
      $selected={selected}
      onClick={handleClick}
      onMouseEnter={enablePreview ? handleMouseEnter : undefined}
      onMouseLeave={enablePreview ? handleMouseLeave : undefined}
    >
      {/* React Flow 连接点 — 顶部 target */}
      <Handle
        type="target"
        position={Position.Top}
        style={{ opacity: 0 }}
        isConnectable={false}
      />

      {/* 角色徽标 + 模型名 */}
      <S.NodeHeader>
        <S.RoleBadge $role={nodeData.role}>
          {nodeData.isContextBoundary ? '新上下文' : ROLE_LABELS[nodeData.role]}
        </S.RoleBadge>
        {nodeData.modelLabel && (
          <S.ModelLabel>{nodeData.modelLabel}</S.ModelLabel>
        )}
      </S.NodeHeader>

      {/* 预览文本 */}
      <S.PreviewText>{nodeData.preview || '(空消息)'}</S.PreviewText>

      {/* 状态点 + 状态文案 + 时间戳 */}
      <S.NodeFooter>
        <S.StatusDot $status={nodeData.status} />
        <S.StatusLabel>{STATUS_LABELS[nodeData.status]}</S.StatusLabel>
        {nodeData.createdAt > 0 && (
          <S.Timestamp>{formatTime(nodeData.createdAt)}</S.Timestamp>
        )}
      </S.NodeFooter>

      {/* React Flow 连接点 — 底部 source */}
      <Handle
        type="source"
        position={Position.Bottom}
        style={{ opacity: 0 }}
        isConnectable={false}
      />
    </S.NodeCard>
  );

  // info 不启用预览时直接渲染卡片
  if (!enablePreview) return card;

  return (
    <Popover
      content={popoverContent}
      trigger="hover"
      open={open}
      placement="right"
      overlayStyle={{ maxWidth: 400, zIndex: 1100 }}
      overlayInnerStyle={{ padding: 12 }}
    >
      {card}
    </Popover>
  );
});

FlowNode.displayName = 'FlowNode';
