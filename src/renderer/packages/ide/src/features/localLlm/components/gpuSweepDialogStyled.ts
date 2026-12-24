/**
 * GpuSweepDialog 的样式组件。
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

// 结果表
export const ResultTable = styled.div`
  margin-top: 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-sm);
`;

// 单行结果
export const ResultRow = styled.div`
  display: grid;
  grid-template-columns: 48px 66px 52px 52px 58px 66px 78px 84px 1fr 72px;
  gap: 6px;
  padding: 6px 8px;
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-sm);
`;

// 结果标题
export const ResultHead = styled(ResultRow)`
  color: ${theme.textMuted};
  border: none;
  padding-top: 0;
  padding-bottom: 0;
`;

// 提示文字
export const Notice = styled.div`
  margin-top: 12px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
`;
