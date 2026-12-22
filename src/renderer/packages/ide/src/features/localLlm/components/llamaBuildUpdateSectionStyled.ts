/**
 * LlamaBuildUpdateSection 的样式组件。
 */

import styled from 'styled-components';
import { localLlmTheme as theme } from '../theme/localLlmTheme';

// 区块
export const Section = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid ${theme.borderSoft};
`;

// 标题
export const Title = styled.div`
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-sm);
  font-weight: var(--void-font-weight-semibold);
`;

// 说明
export const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  line-height: 1.5;
  overflow-wrap: anywhere;
`;

// 行
export const Row = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
`;

// 记录条目
export const RecordRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-sm);
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  overflow-wrap: anywhere;
`;

// 日志
export const Log = styled.pre`
  margin: 0;
  padding: 8px 10px;
  max-height: 140px;
  overflow-y: auto;
  background: ${theme.panel};
  border-radius: var(--void-radius-sm);
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  white-space: pre-wrap;
`;

// 错误
export const ErrorText = styled(Hint)`
  color: ${theme.danger};
`;
