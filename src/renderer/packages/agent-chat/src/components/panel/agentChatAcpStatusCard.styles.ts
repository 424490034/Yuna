// info ACP 连接状态卡样式（横幅卡 + 状态徽标 + 动作按钮，色调随状态切换）：
// info 横幅卡 + 状态徽标 + 文案 + 动作按钮；色调随状态切换（connecting 主题色 / error 红 / dormant 中性）

import styled from 'styled-components';
import { FontSize } from '../../vendor/renderer/packages/ide/src/styles/FontSize';
import { FontWeight } from '../../vendor/renderer/packages/ide/src/styles/FontWeight';
import { Radius } from '../../vendor/renderer/packages/ide/src/styles/Radius';
import { Spacing } from '../../vendor/renderer/packages/ide/src/styles/Spacing';

// info 状态徽标（connecting 呼吸 / dormant 中性点 / error 实心红）
export const ConnectBadge = styled.span<{ 'data-tone': 'connecting' | 'dormant' | 'error' }>`
  flex-shrink: 0;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: ${(p) =>
    p['data-tone'] === 'error'
      ? 'var(--void-status-error)'
      : p['data-tone'] === 'connecting'
        ? 'var(--void-accent)'
        : 'var(--void-fg-2)'};
  animation: ${(p) => (p['data-tone'] === 'connecting' ? 'acpStatusPulse 1.2s ease-in-out infinite' : 'none')};

  @keyframes acpStatusPulse {
    0%,
    100% {
      opacity: 1;
    }
    50% {
      opacity: 0.35;
    }
  }
`;

// info 状态卡容器（横幅式：边框色随色调；与消息区/对话框留出分区间距，防紧贴 composer）
export const ConnectCard = styled.div<{ 'data-tone': 'connecting' | 'dormant' | 'error' }>`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: ${Spacing.SM};
  margin: ${Spacing.SM} 0;
  padding: ${Spacing.SM} ${Spacing.MD};
  border: 1px solid
    ${(p) =>
      p['data-tone'] === 'error'
        ? 'var(--void-status-error)'
        : p['data-tone'] === 'connecting'
          ? 'var(--void-accent)'
          : 'var(--void-border-soft)'};
  border-radius: ${Radius.Large};
  background: var(--void-bg-1);
`;

// info 状态文案
export const ConnectText = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: var(--void-fg-0);
`;

// info 错误详情（主进程下发的原始 message，弱化展示）
export const ErrorHint = styled.span`
  flex-basis: 100%;
  font-size: ${FontSize.XSmall};
  line-height: 1.5;
  color: var(--void-fg-2);
  word-break: break-all;
`;

// info 动作按钮（重试/启动/打开设置；$loading 与原生 disabled 同步禁用视觉，AGENTS loading 强制规则）
export const RetryButton = styled.button<{ $loading?: boolean }>`
  margin-left: auto;
  padding: 3px ${Spacing.MD};
  border: 1px solid var(--void-accent);
  border-radius: ${Radius.Small};
  background: transparent;
  color: var(--void-accent);
  font-size: ${FontSize.XSmall};
  cursor: pointer;
  opacity: ${(p) => (p.$loading ? 0.5 : 1)};
  pointer-events: ${(p) => (p.$loading ? 'none' : 'auto')};

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;
