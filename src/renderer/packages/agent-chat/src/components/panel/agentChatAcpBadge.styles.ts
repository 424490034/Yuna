// info ACP 会话头徽标样式（T23）：五态语义色映射（DESIGN.md §3）+ 唤醒按钮 + 模型/模式选择器

import styled from 'styled-components';
import { FontSize } from '../../vendor/renderer/packages/ide/src/styles/FontSize';
import { FontWeight } from '../../vendor/renderer/packages/ide/src/styles/FontWeight';
import { Radius } from '../../vendor/renderer/packages/ide/src/styles/Radius';
import { Spacing } from '../../vendor/renderer/packages/ide/src/styles/Spacing';

// info 徽标容器（状态点 + 文案 + 动作区横排）
export const BadgeWrap = styled.div`
  display: inline-flex;
  align-items: center;
  gap: ${Spacing.SM};
  min-width: 0;
`;

// info 状态点（语义色由 $tone 驱动；connecting 半透明主色）
export const Dot = styled.span<{ $tone: 'primary' | 'primaryAlpha' | 'muted' | 'warn' | 'error' }>`
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: ${Radius.Full};
  background: ${(props) =>
    props.$tone === 'primary'
      ? 'var(--void-accent)'
      : props.$tone === 'primaryAlpha'
        ? 'color-mix(in srgb, var(--void-accent) 12%, transparent)'
        : props.$tone === 'warn'
          ? 'var(--void-fg-3)'
          : props.$tone === 'error'
            ? 'var(--void-status-error)'
            : 'var(--void-fg-2)'};
  border: 1px solid var(--void-border-soft);
  animation: ${(props) => (props.$tone === 'primaryAlpha' ? 'acp-badge-pulse 1.2s ease-in-out infinite' : 'none')};

  @keyframes acp-badge-pulse {
    0%,
    100% {
      opacity: 1;
    }
    50% {
      opacity: 0.4;
    }
  }
`;

// info 状态文案
export const StateText = styled.span`
  flex: none;
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  color: var(--void-fg-2);
`;

// info 立即唤醒文字按钮（dormant 态专属）
export const WakeButton = styled.button<{ $loading?: boolean }>`
  flex: none;
  border: none;
  background: transparent;
  padding: 0;
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  color: var(--void-accent);
  cursor: ${(props) => (props.$loading ? 'wait' : 'pointer')};
  opacity: ${(props) => (props.$loading ? 0.6 : 1)};
`;

// info 错误消息文本（error 态展示主进程下发的恢复说明）
export const ErrorText = styled.span`
  flex: none;
  font-size: ${FontSize.XSmall};
  color: var(--void-status-error);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 220px;
`;

// info 配置选择器容器（模型/模式横排；仅候选列表非空时渲染）
export const ConfigRow = styled.div`
  display: inline-flex;
  align-items: center;
  gap: ${Spacing.SM};
  min-width: 0;
`;

// info 配置项标签
export const ConfigLabel = styled.span`
  flex: none;
  font-size: ${FontSize.XSmall};
  color: var(--void-fg-2);
`;

// info 选择器包裹（antd Select 尺寸收敛）
export const SelectWrap = styled.div<{ $loading?: boolean }>`
  flex: none;
  min-width: 96px;
  max-width: 180px;
  opacity: ${(props) => (props.$loading ? 0.6 : 1)};
  pointer-events: ${(props) => (props.$loading ? 'none' : 'auto')};

  .ant-select-single {
    font-size: ${FontSize.XSmall};
  }
`;

// info 三态确认标记（请求已受理、等待 CLI config_sync 回推）
export const PendingHint = styled.span`
  flex: none;
  font-size: ${FontSize.XSmall};
  color: var(--void-accent);
`;

// info YOLO 开关项（T26：标签 + Switch 横排；supportsYolo 门控渲染）
export const YoloItem = styled.div`
  display: inline-flex;
  align-items: center;
  gap: ${Spacing.XS};
  flex: none;
`;
