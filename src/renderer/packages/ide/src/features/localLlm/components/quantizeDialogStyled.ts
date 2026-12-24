/**
 * QuantizeDialog 的样式组件。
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

// 状态展示
export const StatusText = styled.div`
  margin-top: 12px;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-sm);
  overflow-wrap: anywhere;
`;

// 空模型提示
export const Notice = styled.div`
  margin-top: 16px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
`;

// 操作按钮行
export const ActionRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;
