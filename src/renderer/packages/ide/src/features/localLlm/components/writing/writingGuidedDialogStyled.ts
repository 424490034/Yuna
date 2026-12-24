/**
 * WritingGuidedDialog 的样式组件。
 */

import styled from 'styled-components';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';

// 步骤条
export const Steps = styled.div`
  display: flex;
  gap: 8px;
  margin-bottom: 10px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 当前步骤
export const StepActive = styled.span`
  color: ${theme.accent};
  font-weight: var(--void-font-weight-semibold);
`;

// 字段
export const Field = styled.label`
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 8px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 行
export const Row = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin: 8px 0;
`;

// 提案项
export const Proposal = styled.div`
  padding: 6px 10px;
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-sm);
  font-size: var(--void-font-size-xs);
  color: ${theme.textPrimary};
  margin-bottom: 4px;
`;

// 提示
export const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 固定宽度的选择器容器
export const SelectWidth = styled.div`
  width: 240px;
`;
