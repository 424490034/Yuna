/**
 * WritingSidePanel 的样式组件。
 */

import styled from 'styled-components';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';

// 侧栏
export const Panel = styled.aside`
  width: 340px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-left: 1px solid ${theme.borderSoft};
  background: ${theme.panel};
`;

// 分页条
export const Tabs = styled.div`
  display: flex;
  gap: 2px;
  padding: 6px;
  border-bottom: 1px solid ${theme.borderSoft};
`;

// 分页按钮
export const TabButton = styled.button<{ $active: boolean }>`
  flex: 1;
  border: none;
  cursor: pointer;
  padding: 6px 0;
  border-radius: var(--void-radius-sm);
  font-size: var(--void-font-size-xs);
  font-weight: var(--void-font-weight-medium);
  background: ${(p) => (p.$active ? theme.selected : 'transparent')};
  color: ${(p) => (p.$active ? theme.accent : theme.textMuted)};
`;

// 分页内容
export const Body = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
`;

// 字段
export const Field = styled.label`
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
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

// 提示词预览
export const PromptBox = styled.pre`
  margin: 0;
  padding: 10px 12px;
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-sm);
  background: ${theme.overlay};
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-xs);
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 460px;
  overflow-y: auto;
`;

// 卡片
export const Card = styled.div`
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-sm);
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  background: ${theme.overlay};
`;

// 卡片标题
export const CardTitle = styled.div`
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-xs);
  font-weight: var(--void-font-weight-semibold);
`;

// 检查发现卡片
export const FindingCard = styled(Card)`
  border-left: 3px solid ${theme.warning};
`;

// 统计行
export const StatRow = styled.div`
  display: flex;
  justify-content: space-between;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;
