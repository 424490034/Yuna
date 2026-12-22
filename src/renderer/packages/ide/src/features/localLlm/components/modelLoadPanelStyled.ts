/**
 * ModelLoadPanel 的样式组件。
 */

import styled from 'styled-components';
import { localLlmTheme as theme } from '../theme/localLlmTheme';

// 加载面板根容器
export const PanelWrap = styled.section`
  display: flex;
  flex-direction: column;
  gap: 14px;
`;

// 参数折叠行
export const ToggleRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
`;

// 底部操作区
export const Footer = styled.div`
  position: sticky;
  bottom: -20px;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  margin: 4px -20px -20px;
  padding: 12px 20px;
  border-top: 1px solid ${theme.border};
  background: ${theme.panel};
`;

// 操作提示
export const ActionHint = styled.span`
  flex: 1;
  min-width: 0;
  font-size: var(--void-font-size-xs);
  line-height: 1.4;
  color: ${theme.textMuted};
`;
