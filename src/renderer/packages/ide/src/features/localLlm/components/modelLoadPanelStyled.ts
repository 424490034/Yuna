/**
 * ModelLoadPanel 的样式组件。
 */

import styled from 'styled-components';
import { localLlmTheme as theme } from '../theme/localLlmTheme';

// 加载面板根容器：pebble 大圆角卡
export const PanelWrap = styled.section`
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px 18px;
  border: 1px solid ${theme.border};
  border-radius: 24px;
  background: ${theme.panel};
`;

// 参数折叠行
export const ToggleRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
`;

// 底部操作区：卡片内上分隔线，按钮胶囊化
export const Footer = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 2px;
  padding-top: 12px;
  border-top: 1px solid ${theme.borderSoft};

  .ant-btn {
    border-radius: 9999px;
    min-height: 38px;
    font-weight: 600;
  }
`;

// 操作提示
export const ActionHint = styled.span`
  flex: 1;
  min-width: 0;
  font-size: var(--void-font-size-xs);
  line-height: 1.4;
  color: ${theme.textMuted};
`;

// 标题与术语提示按钮的并排容器
export const TitleGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 2px;
`;
