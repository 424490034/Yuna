/**
 * AdventurePlayView 的样式组件。
 */

import styled from 'styled-components';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { Tag } from 'antd';

// 容器
export const Wrap = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px 22px 18px;
  background: ${theme.background};
`;

// 顶栏
export const Header = styled.header`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 16px;
  border: 1px solid ${theme.border};
  border-radius: 20px;
  background: ${theme.panel};
`;

// 标题
export const Title = styled.div`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: var(--void-font-weight-semibold);
  color: ${theme.textPrimary};
`;

// 状态文字
export const Status = styled.span`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 主体
export const Body = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 24px 28px;
  border: 1px solid ${theme.border};
  border-radius: 24px;
  background: ${theme.panel};
  scrollbar-width: thin;
`;

// 内容列
export const Column = styled.div`
  max-width: 880px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
`;

// 段落
export const Passage = styled.article`
  white-space: pre-wrap;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-md);
  line-height: 1.75;
`;

// 步骤说明
export const Step = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
  font-style: italic;
  border-left: 2px solid ${theme.border};
  padding-left: 10px;
`;

// 选项列表
export const ChoiceList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

// 操作行
export const ActionRow = styled.div`
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
`;

// 提示条
export const Notice = styled.div`
  padding: 8px 12px;
  border-radius: var(--void-radius-sm);
  border: 1px solid ${theme.borderSoft};
  background: ${theme.panel};
  color: ${theme.textSecondary};
  font-size: var(--void-font-size-sm);
`;

// 错误条
export const ErrorNotice = styled(Notice)`
  border-color: ${theme.danger};
  color: ${theme.danger};
  background: ${theme.dangerSoft};
`;

// 状态面板
export const StatePanel = styled.section`
  border: 1px solid ${theme.borderSoft};
  border-radius: 18px;
  padding: 12px 16px;
  background: ${theme.overlay};
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  line-height: 1.6;
`;

// 完结标记
export const EndTag = styled(Tag)`
  margin-left: 8px;
`;
