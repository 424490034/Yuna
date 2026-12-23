// info ACP 回合卡死提示条样式：复用 --void-* 主题令牌，明暗两套跟随
import styled from 'styled-components';
import { FontSize } from '../../vendor/renderer/packages/ide/src/styles/FontSize';
import { FontWeight } from '../../vendor/renderer/packages/ide/src/styles/FontWeight';
import { Radius } from '../../vendor/renderer/packages/ide/src/styles/Radius';
import { Spacing } from '../../vendor/renderer/packages/ide/src/styles/Spacing';

// info 提示条容器（列宽与流式区一致：720px 居中）
export const StallBanner = styled.div`
  display: flex;
  align-items: center;
  gap: ${Spacing.SM};
  width: min(100%, 720px);
  max-width: min(100%, 720px);
  align-self: center;
  box-sizing: border-box;
  padding: ${Spacing.SM} ${Spacing.MD};
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Medium};
  background: var(--void-bg-1);
`;

// info 状态圆点（warning 琥珀 / aborting 红；颜色走主题令牌）
export const StallDot = styled.span<{ $tone: 'warning' | 'aborting' }>`
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: ${(p) =>
    p.$tone === 'aborting' ? 'var(--void-status-danger)' : 'var(--void-status-warning)'};
`;

// info 文案区（标题 + 说明两行）
export const StallTextWrap = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
`;

// info 主文案
export const StallTitle = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: var(--void-fg-0);
`;

// info 辅助说明
export const StallHint = styled.span`
  font-size: ${FontSize.XSmall};
  color: var(--void-fg-3);
`;

// info 强制停止按钮（主题令牌 + loading 态）
export const StallStopButton = styled.button`
  flex: none;
  padding: 4px ${Spacing.MD};
  border: 1px solid var(--void-border);
  border-radius: ${Radius.Small};
  background: transparent;
  color: var(--void-fg-1);
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  cursor: pointer;
  transition: border-color 120ms ease, color 120ms ease;
  &:hover:not(:disabled) {
    border-color: var(--void-status-danger);
    color: var(--void-status-danger);
  }
  &:disabled {
    cursor: not-allowed;
    opacity: 0.6;
  }
`;
