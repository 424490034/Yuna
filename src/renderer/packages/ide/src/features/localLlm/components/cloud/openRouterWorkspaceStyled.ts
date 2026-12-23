/**
 * OpenRouterWorkspace 的样式组件。
 */

import styled from 'styled-components';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';

// 页面
export const Wrap = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 24px;
`;

// 居中列
export const Column = styled.div`
  max-width: 820px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
`;

// 标题
export const Title = styled.h1`
  margin: 0;
  font-size: var(--void-font-size-lg);
  font-weight: var(--void-font-weight-semibold);
  color: ${theme.textPrimary};
`;

// 卡片
export const Card = styled.section`
  border: 1px solid ${theme.border};
  border-radius: var(--void-radius-lg);
  background: ${theme.panel};
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;

  > strong {
    font-size: var(--void-font-size-md);
    color: ${theme.textPrimary};
  }
`;

// 行
export const Row = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
`;

// 提示
export const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  line-height: 1.6;
`;

// 模型行
export const ModelRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 0;
  border-bottom: 1px solid ${theme.borderSoft};
  font-size: var(--void-font-size-xs);
  color: ${theme.textPrimary};
`;

// 模型名
export const ModelName = styled.span`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;
