// info ACP 消息队列栏样式（T27）：回合中待发送队列（摘要行 + 条目编辑/删除 + 清空）

import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontFamily } from '../../../../styles/FontFamily';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { Radius } from '../../../../styles/Radius';
import { Spacing } from '../../../../styles/Spacing';

// info 队列栏容器
export const QueueBar = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Spacing.SM};
  padding: ${Spacing.SM} ${Spacing.MD};
  border: 1px solid ${Color.BorderColor};
  border-radius: ${Radius.Medium};
  background: ${Color.CardBg};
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
  color: ${Color.TextSecondary};
`;

// info 清空按钮（文字按钮）
export const ClearButton = styled.button<{ $disabled?: boolean }>`
  flex: none;
  border: none;
  background: transparent;
  padding: 0;
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
  cursor: ${(p) => (p.$disabled ? 'wait' : 'pointer')};
  opacity: ${(p) => (p.$disabled ? 0.5 : 1)};
  pointer-events: ${(p) => (p.$disabled ? 'none' : 'auto')};

  &:hover {
    color: ${Color.Error};
  }
`;

// info 条目列表
export const ItemList = styled.ul`
  display: flex;
  flex-direction: column;
  gap: ${Spacing.XS};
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
  color: ${Color.TextPrimary};
`;

// info 行内编辑输入
export const ItemInput = styled.input`
  flex: 1 1 auto;
  min-width: 0;
  padding: 2px ${Spacing.XS};
  border: 1px solid ${Color.InputBorder};
  border-radius: ${Radius.Small};
  background: ${Color.InputBackground};
  color: ${Color.InputForeground};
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
  color: ${(p) => (p.$danger ? Color.Error : Color.Primary)};
  cursor: ${(p) => (p.$disabled ? 'wait' : 'pointer')};
  opacity: ${(p) => (p.$disabled ? 0.5 : 1)};
  pointer-events: ${(p) => (p.$disabled ? 'none' : 'auto')};
`;
