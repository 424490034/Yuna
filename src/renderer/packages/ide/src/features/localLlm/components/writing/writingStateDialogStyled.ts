/**
 * WritingStateDialog 的样式组件。
 */

import styled from 'styled-components';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';

// 事实行
export const FactRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-sm);
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-xs);
  overflow-wrap: anywhere;
`;

// 列表
export const List = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 260px;
  overflow-y: auto;
  margin: 8px 0;
`;

// 新增表单行
export const Row = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
`;

// 提示
export const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 固定宽度的字段容器
export const FieldWidth = styled.div<{ $w: number }>`
  width: ${(p) => p.$w}px;
`;
