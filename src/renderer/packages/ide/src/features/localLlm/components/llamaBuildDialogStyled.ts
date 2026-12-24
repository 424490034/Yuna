/**
 * LlamaBuildDialog 的样式组件。
 */

import styled from 'styled-components';
import { localLlmTheme as theme } from '../theme/localLlmTheme';

// 说明文字
export const Hint = styled.div`
  margin: 6px 0 10px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
`;

// 当前状态
export const StatusText = styled.div`
  margin-top: 12px;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-sm);
  overflow-wrap: anywhere;
`;

// 按钮行
export const ActionRow = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 10px;
`;

// 区块分隔线
export const SectionDivider = styled.hr`
  margin: 16px 0 10px;
  border: none;
  border-top: 1px solid ${theme.borderSoft};
`;
