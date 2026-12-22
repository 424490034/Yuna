/**
 * NewAdventureDialog 的样式组件。
 */

import styled from 'styled-components';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';

// 表单行
export const FieldRow = styled.label`
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 10px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
`;

// 两列表单
export const TwoColumn = styled.div`
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
`;

// 预设开局按钮组
export const StarterRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 10px;
`;

// 提示文字
export const Hint = styled.div`
  margin: 4px 0 10px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;
