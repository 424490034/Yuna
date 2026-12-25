/**
 * DatasetWorkspace 的样式组件。
 */

import styled from 'styled-components';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';

// 容器
export const Wrap = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
`;

// 左侧列表
export const Side = styled.aside`
  width: 240px;
  flex-shrink: 0;
  border-right: 1px solid ${theme.border};
  background: ${theme.background};
  display: flex;
  flex-direction: column;
  min-height: 0;
`;

// 左侧头部
export const SideHead = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 10px 12px;
  border-bottom: 1px solid ${theme.border};
`;

// 侧栏标题
export const SideTitle = styled.div`
  flex: 1;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-sm);
  font-weight: var(--void-font-weight-semibold);
`;

// 列表
export const List = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

// 列表项
export const ListItem = styled.button<{ $active: boolean }>`
  border: none;
  text-align: left;
  cursor: pointer;
  padding: 10px 12px;
  border: 1px solid transparent;
  border-radius: 14px;
  background: ${(p) => (p.$active ? theme.selected : 'transparent')};
  color: ${(p) => (p.$active ? theme.accent : theme.textPrimary)};
  font-size: var(--void-font-size-xs);
  display: flex;
  flex-direction: column;
  gap: 2px;
  transition: background 0.15s ease;

  &:hover {
    background: ${(p) => (p.$active ? theme.selected : theme.hover)};
  }
`;

// 列表项次要文字
export const ListMeta = styled.span`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 右侧主体
export const Main = styled.div`
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  border: 1px solid ${theme.border};
  border-radius: 24px;
  background: ${theme.panel};
`;

// 提示
export const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  line-height: 1.6;
`;
