// info ACP elicitation 内联卡样式：表单卡 + 字段行 + 提交/取消按钮（沿用 yuna 主题令牌）

import styled from 'styled-components';
import { FontFamily } from '../../vendor/renderer/packages/ide/src/styles/FontFamily';
import { FontSize } from '../../vendor/renderer/packages/ide/src/styles/FontSize';
import { FontWeight } from '../../vendor/renderer/packages/ide/src/styles/FontWeight';
import { Radius } from '../../vendor/renderer/packages/ide/src/styles/Radius';
import { Spacing } from '../../vendor/renderer/packages/ide/src/styles/Spacing';

// info 表单卡容器（横幅式：强调需要用户输入）
export const ElicitationCard = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Spacing.SM};
  padding: ${Spacing.MD};
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Large};
  background: var(--void-bg-1);
`;

// info 卡头行（标题 + 截止时间）
export const CardHead = styled.div`
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: ${Spacing.SM};
`;

// info 卡标题
export const CardTitle = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: var(--void-fg-0);
`;

// info 截止提示
export const DeadlineHint = styled.span`
  font-family: ${FontFamily.Mono};
  font-size: ${FontSize.XSmall};
  color: var(--void-fg-2);
`;

// info 表单提示文案（保留完整上下文，不与字段标题重复）
export const MessageText = styled.p`
  margin: 0;
  font-size: ${FontSize.XSmall};
  line-height: 1.6;
  color: var(--void-fg-2);
  white-space: pre-wrap;
  word-break: break-word;
`;

// info 字段列表
export const FieldList = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Spacing.SM};
`;

// info 字段行
export const FieldRow = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

// info 字段标题
export const FieldLabel = styled.span`
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  color: var(--void-fg-1);
`;

// info 必填标记
export const RequiredMark = styled.span`
  margin-left: 4px;
  color: var(--void-status-warning);
`;

// info 字段说明
export const FieldDescription = styled.span`
  font-size: ${FontSize.XSmall};
  color: var(--void-fg-2);
`;

// info 文本/数字输入
export const TextInput = styled.input`
  padding: 4px ${Spacing.SM};
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Small};
  background: var(--void-bg-0);
  color: var(--void-fg-0);
  font-size: ${FontSize.XSmall};
  outline: none;

  &:focus {
    border-color: var(--void-accent);
  }
`;

// info 下拉选择
export const SelectInput = styled.select`
  padding: 4px ${Spacing.SM};
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Small};
  background: var(--void-bg-0);
  color: var(--void-fg-0);
  font-size: ${FontSize.XSmall};
  outline: none;
`;

// info 勾选项行
export const CheckRow = styled.label`
  display: flex;
  align-items: center;
  gap: ${Spacing.SM};
  font-size: ${FontSize.XSmall};
  color: var(--void-fg-0);
  cursor: pointer;
`;

// info 操作按钮行
export const ActionRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: ${Spacing.SM};
`;

// info 操作按钮
export const ActionButton = styled.button<{ $tone: 'primary' | 'neutral'; $disabled: boolean }>`
  padding: 3px ${Spacing.MD};
  border: 1px solid ${(p) => (p.$tone === 'primary' ? 'var(--void-accent)' : 'var(--void-border-soft)')};
  border-radius: ${Radius.Small};
  background: ${(p) => (p.$tone === 'primary' ? 'var(--void-accent)' : 'transparent')};
  color: ${(p) => (p.$tone === 'primary' ? 'var(--void-bg-0)' : 'var(--void-fg-0)')};
  font-size: ${FontSize.XSmall};
  cursor: pointer;
  opacity: ${(p) => (p.$disabled ? 0.5 : 1)};
  pointer-events: ${(p) => (p.$disabled ? 'none' : 'auto')};

  &:hover {
    opacity: 0.85;
  }
`;

// info 提交成功/错误提示
export const StatusHint = styled.span<{ $tone: 'success' | 'error' }>`
  font-size: ${FontSize.XSmall};
  color: ${(p) => (p.$tone === 'success' ? 'var(--void-status-success)' : 'var(--void-status-warning)')};
`;
