// info 同步状态指示器组件
// info 显示同步状态（连接中、同步中、已同步、错误）

import React from 'react';
import { SyncOperationState } from './types';
import styled from 'styled-components';

// info 状态指示器 Props
export interface SyncStatusIndicatorProps {
  // info 同步状态
  state: SyncOperationState;
  // info 是否显示标签文字
  showLabel?: boolean;
  // info 自定义 CSS 类名
  className?: string;
  // info 点击回调
  onClick?: () => void;
}

// info 状态颜色映射（使用主题状态色变量，跟随深浅色）
const STATUS_COLORS: Record<SyncOperationState, string> = {
  [SyncOperationState.IDLE]: 'var(--text-tertiary)',
  [SyncOperationState.LOADING]: 'var(--primary)',
  [SyncOperationState.SUCCESS]: 'var(--success)',
  [SyncOperationState.ERROR]: 'var(--error)',
};

// info 状态标签
const STATUS_LABELS: Record<SyncOperationState, string> = {
  [SyncOperationState.IDLE]: '就绪',
  [SyncOperationState.LOADING]: '同步中',
  [SyncOperationState.SUCCESS]: '已同步',
  [SyncOperationState.ERROR]: '同步失败',
};

// info 样式：指示器容器
const IndicatorContainer = styled.span<{ $color: string }>`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: ${({ onClick }) => (onClick ? 'pointer' : 'default')};
`;

// info 样式：指示点
const Dot = styled.span<{ $color: string; $isLoading: boolean }>`
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background-color: ${({ $color }) => $color};
  ${({ $isLoading }) =>
    $isLoading
      ? `
    animation: syncPulse 1.5s ease-in-out infinite;
  `
      : ''}

  @keyframes syncPulse {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.4; }
  }
`;

// info 样式：标签
const Label = styled.span<{ $color: string }>`
  font-size: 12px;
  color: ${({ $color }) => $color};
  white-space: nowrap;
`;

// info 同步状态指示器组件
export const SyncStatusIndicator: React.FC<SyncStatusIndicatorProps> = ({
  state,
  showLabel = true,
  className,
  onClick,
}) => {
  const color = STATUS_COLORS[state] ?? STATUS_COLORS[SyncOperationState.IDLE];
  const label = STATUS_LABELS[state] ?? STATUS_LABELS[SyncOperationState.IDLE];
  const isLoading = state === SyncOperationState.LOADING;

  return (
    <IndicatorContainer
      $color={color}
      className={className}
      onClick={onClick}
    >
      <Dot $color={color} $isLoading={isLoading} />
      {showLabel && <Label $color={color}>{label}</Label>}
    </IndicatorContainer>
  );
};