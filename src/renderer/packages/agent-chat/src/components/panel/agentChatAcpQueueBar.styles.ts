// info ACP 消息队列栏样式（T27）：回合中待发送队列（摘要行 + 条目编辑/删除 + 清空）

import styled from 'styled-components';
import { FontFamily } from '../../vendor/renderer/packages/ide/src/styles/FontFamily';
import { FontSize } from '../../vendor/renderer/packages/ide/src/styles/FontSize';
import { FontWeight } from '../../vendor/renderer/packages/ide/src/styles/FontWeight';
import { Radius } from '../../vendor/renderer/packages/ide/src/styles/Radius';
import { Spacing } from '../../vendor/renderer/packages/ide/src/styles/Spacing';

// info 队列栏容器
export const QueueBar = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Spacing.SM};
  padding: ${Spacing.SM} ${Spacing.MD};
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Large};
  background: var(--void-bg-1);
`;

// info 摘要行（N 条待发送 + 清空按钮）
export const SummaryRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${Spacing.SM};
`;

// info 摘要文案
export const SummaryText = styled.span`
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  color: var(--void-fg-2);
`;

// info 清空按钮（文字按钮）
export const ClearButton = styled.button<{ $disabled?: boolean }>`
  flex: none;
  border: none;
  background: transparent;
  padding: 0;
  font-size: ${FontSize.XSmall};
  color: var(--void-fg-2);
  cursor: ${(p) => (p.$disabled ? 'wait' : 'pointer')};
  opacity: ${(p) => (p.$disabled ? 0.5 : 1)};
  pointer-events: ${(p) => (p.$disabled ? 'none' : 'auto')};

  &:hover {
    color: var(--void-status-error);
  }
`;

// info 条目列表
export const ItemList = styled.ul`
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
`;

// info 单条目行（文本 + 动作）
export const ItemRow = styled.li`
  display: flex;
  align-items: center;
  gap: ${Spacing.SM};
  min-width: 0;
`;

// info 条目文本（单行截断）
export const ItemText = styled.span`
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: ${FontFamily.Mono};
  font-size: ${FontSize.XSmall};
  color: var(--void-fg-0);
`;

// info 行内编辑输入
export const ItemInput = styled.input`
  flex: 1 1 auto;
  min-width: 0;
  padding: 2px ${Spacing.XS};
  border: 1px solid var(--void-border);
  border-radius: ${Radius.Small};
  background: var(--void-bg-2);
  color: var(--void-fg-0);
  font-family: ${FontFamily.Mono};
  font-size: ${FontSize.XSmall};
  outline: none;
`;

// info 行内动作按钮（编辑确认/删除）
export const ItemAction = styled.button<{ $danger?: boolean; $disabled?: boolean }>`
  flex: none;
  border: none;
  background: transparent;
  padding: 0;
  font-size: ${FontSize.XSmall};
  color: ${(p) => (p.$danger ? 'var(--void-status-error)' : 'var(--void-accent)')};
  cursor: ${(p) => (p.$disabled ? 'wait' : 'pointer')};
  opacity: ${(p) => (p.$disabled ? 0.5 : 1)};
  pointer-events: ${(p) => (p.$disabled ? 'none' : 'auto')};
`;
