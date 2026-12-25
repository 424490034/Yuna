/**
 * DeveloperWorkspace 的样式组件。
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
  width: 100%;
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

// 字段
export const Field = styled.label`
  display: flex;
  flex-direction: column;
  gap: 8px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 布尔设置行：控件在左，说明文字在右
export const ToggleField = styled.label`
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 10px;
  color: ${theme.textSecondary};
  font-size: var(--void-font-size-xs);
  line-height: 1.55;
  cursor: pointer;

  > span {
    flex: 1;
    min-width: 0;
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

// 卡片
export const Card = styled.section`
  border: 1px solid ${theme.border};
  border-radius: 24px;
  background: ${theme.panel};
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;

  > strong {
    font-size: var(--void-font-size-md);
    color: ${theme.textPrimary};
  }
`;

// 表格
export const Table = styled.table`
  width: 100%;
  border-collapse: collapse;
  font-size: var(--void-font-size-xs);
  color: ${theme.textPrimary};

  th,
  td {
    text-align: left;
    padding: 8px 6px;
    border-bottom: 1px solid ${theme.borderSoft};
  }

  th {
    color: ${theme.textMuted};
    font-weight: var(--void-font-weight-medium);
  }
`;
