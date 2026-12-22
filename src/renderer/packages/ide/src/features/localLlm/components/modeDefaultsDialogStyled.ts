/**
 * ModeDefaultsDialog 的样式组件。
 */

import styled from 'styled-components';
import { localLlmTheme as theme } from '../theme/localLlmTheme';

// 表单行
export const FieldRow = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 10px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
`;

// 开关行
export const SwitchRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 12px 0 8px;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-sm);
`;

// 区块分隔线
export const SectionDivider = styled.hr`
  margin: 14px 0 8px;
  border: none;
  border-top: 1px solid ${theme.borderSoft};
`;

// 提示文字
export const Hint = styled.div`
  margin: 4px 0 8px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  line-height: 1.5;
`;

// 状态文字
export const StatusText = styled.div`
  margin-top: 10px;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-sm);
`;

// 操作按钮行
export const ActionRow = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
`;
