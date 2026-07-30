// info FlowNode 样式定义 — 富信息卡片节点
// info 角色着色 + active 路径高亮 + inactive 分支淡化

import styled from 'styled-components';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';
import type { MessageRole, NodeStatus } from './Flow.types';

/** 节点卡片根容器 */
export const NodeCard = styled.div<{
  $role: MessageRole;
  $isActivePath: boolean;
  $isInactiveBranch: boolean;
  $isContextBoundary: boolean;
  $selected?: boolean;
}>`
  width: 220px;
  min-height: 112px;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid;
  display: flex;
  flex-direction: column;
  gap: 6px;
  cursor: pointer;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;

  // info 角色着色
  background: ${({ $role, $isContextBoundary }) => {
    if ($isContextBoundary) return 'var(--background-secondary)';
    if ($role === 'user') return 'var(--success-bg, hsl(140 84% 95%))';
    if ($role === 'assistant') return 'var(--info-bg, hsl(210 95% 95%))';
    return 'var(--background-secondary)';
  }};

  border-color: ${({ $role, $isContextBoundary }) => {
    if ($isContextBoundary) return 'var(--border-color)';
    if ($role === 'user') return 'color-mix(in srgb, var(--success) 35%, transparent)';
    if ($role === 'assistant') return 'color-mix(in srgb, var(--info, hsl(210 95% 50%)) 35%, transparent)';
    return 'var(--border-color)';
  }};

  // info 选中状态
  ${({ $selected }) =>
    $selected &&
    `
    border-color: var(--primary) !important;
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--primary) 20%, transparent);
  `}

  // info 活跃路径高亮 — 加粗边框 + 主色阴影
  ${({ $isActivePath, $selected }) =>
    $isActivePath &&
    !$selected &&
    `
    border-color: var(--primary) !important;
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--primary) 15%, transparent);
  `}

  // info 非活跃分支淡化
  opacity: ${({ $isInactiveBranch }) => ($isInactiveBranch ? 0.55 : 1)};

  &:hover {
    border-color: var(--primary);
    box-shadow: 0 2px 8px color-mix(in srgb, var(--foreground) 8%, transparent);
  }
`;

/** 节点头部 — 角色徽标 + 模型名 */
export const NodeHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
`;

/** 角色徽标 */
export const RoleBadge = styled.span<{ $role: MessageRole }>`
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  padding: 1px 6px;
  border-radius: 4px;
  white-space: nowrap;

  background: ${({ $role }) => {
    if ($role === 'user') return 'color-mix(in srgb, var(--success) 15%, transparent)';
    if ($role === 'assistant') return 'color-mix(in srgb, var(--info, hsl(210 95% 50%)) 15%, transparent)';
    return 'var(--background-secondary)';
  }};
  color: ${({ $role }) => {
    if ($role === 'user') return 'var(--success)';
    if ($role === 'assistant') return 'var(--info, hsl(210 95% 50%))';
    return 'var(--text-secondary)';
  }};
`;

/** 模型名称（mono 字体） */
export const ModelLabel = styled.span`
  font-size: ${FontSize.XSmall};
  color: var(--text-desc);
  font-family: 'SF Mono', 'Fira Code', 'Consolas', monospace;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 120px;
`;

/** 预览文本区 */
export const PreviewText = styled.div`
  font-size: ${FontSize.Small};
  color: var(--text-primary);
  line-height: 1.4;
  flex: 1;
  min-height: 36px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  text-overflow: ellipsis;
  word-break: break-word;
`;

/** 节点底部 — 状态点 + 状态文案 + 时间戳 */
export const NodeFooter = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
`;

/** 状态圆点 */
export const StatusDot = styled.span<{ $status: NodeStatus }>`
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;

  background: ${({ $status }) => {
    switch ($status) {
      case 'success':
        return 'var(--success)';
      case 'error':
        return 'var(--error)';
      case 'streaming':
      case 'pending':
        return 'var(--warning)';
      case 'paused':
      default:
        return 'var(--text-desc)';
    }
  }};

  // info streaming 状态的脉冲动画
  ${({ $status }) =>
    ($status === 'streaming' || $status === 'pending') &&
    `
    animation: flow-node-pulse 1.5s ease-in-out infinite;
  `}
`;

/** 状态文案 */
export const StatusLabel = styled.span`
  font-size: ${FontSize.XSmall};
  color: var(--text-secondary);
  white-space: nowrap;
`;

/** 时间戳 */
export const Timestamp = styled.span`
  font-size: ${FontSize.XSmall};
  color: var(--text-desc);
  margin-left: auto;
  white-space: nowrap;
`;

// ============================================================
// Popover hover 预览样式
// ============================================================

/** 预览容器 */
export const PreviewContainer = styled.div`
  max-width: 380px;
  max-height: 60vh;
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

/** 预览头部 — 角色徽标 + 模型名 + 状态 + 时间 */
export const PreviewHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  flex-wrap: wrap;
`;

/** 预览中的角色徽标 */
export const PreviewRole = styled.span<{ $role: MessageRole }>`
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  padding: 1px 6px;
  border-radius: 4px;
  white-space: nowrap;

  background: ${({ $role }) => {
    if ($role === 'user') return 'color-mix(in srgb, var(--success) 15%, transparent)';
    if ($role === 'assistant') return 'color-mix(in srgb, var(--info, hsl(210 95% 50%)) 15%, transparent)';
    return 'var(--background-secondary)';
  }};
  color: ${({ $role }) => {
    if ($role === 'user') return 'var(--success)';
    if ($role === 'assistant') return 'var(--info, hsl(210 95% 50%))';
    return 'var(--text-secondary)';
  }};
`;

/** 预览中的模型名 */
export const PreviewModel = styled.span`
  font-size: ${FontSize.XSmall};
  color: var(--text-desc);
  font-family: 'SF Mono', 'Fira Code', 'Consolas', monospace;
`;

/** 预览中的状态区域 */
export const PreviewStatus = styled.div`
  display: flex;
  align-items: center;
  gap: 3px;
  font-size: ${FontSize.XSmall};
  color: var(--text-secondary);
`;

/** 预览中的时间戳 */
export const PreviewTime = styled.span`
  font-size: ${FontSize.XSmall};
  color: var(--text-desc);
  margin-left: auto;
`;

/** 预览正文 — 完整消息内容 */
export const PreviewBody = styled.div`
  font-size: ${FontSize.Small};
  line-height: 1.5;
  color: var(--text-primary);
  white-space: pre-wrap;
  word-break: break-word;
  overflow-y: auto;
  max-height: 50vh;
`;
