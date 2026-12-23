/**
 * CodingWorkspace 的样式组件。
 */

import styled from 'styled-components';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';

// 容器
export const Wrap = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
`;

// 顶栏
export const Header = styled.header`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 20px;
  border-bottom: 1px solid ${theme.border};
  background: ${theme.panel};
  background: ${theme.panel};
`;

// 标题
export const Title = styled.div`
  flex: 1;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-lg);
  font-weight: var(--void-font-weight-semibold);
`;

// 页头文字块：eyebrow + 标题两行
export const HeadBlock = styled.div`
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
`;

// 消息区
export const Messages = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0 24px;
`;

// 消息居中列
export const MessageColumn = styled.div`
  width: 100%;
  max-width: 768px;
  margin: 0 auto;
  padding: 24px 0 8px;
  display: flex;
  flex-direction: column;
  gap: 18px;
`;

// 消息气泡
export const Bubble = styled.div<{ $user: boolean }>`
  max-width: 820px;
  padding: 10px 14px;
  border-radius: var(--void-radius-md);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.7;
  font-size: var(--void-font-size-sm);
  color: ${theme.textPrimary};
  background: ${(p) => (p.$user ? theme.selected : theme.panel)};
  border: 1px solid ${theme.borderSoft};
  align-self: ${(p) => (p.$user ? 'flex-end' : 'flex-start')};
`;

// 空状态
export const Empty = styled.div`
  margin: 72px auto;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
  text-align: center;
  line-height: 1.7;
`;

// 输入区
export const Composer = styled.div`
  padding: 12px 24px;
  border-top: 1px solid ${theme.borderSoft};
`;

// 输入居中列
export const ComposerColumn = styled.div`
  width: 100%;
  max-width: 768px;
  margin: 0 auto;
  display: flex;
  align-items: flex-end;
  gap: 8px;
`;

// 提示词匹配列表
export const PromptMatches = styled.div`
  width: 100%;
  max-width: 768px;
  margin: 0 auto 6px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
`;

// 错误
export const ErrorText = styled.div`
  color: ${theme.danger};
  font-size: var(--void-font-size-xs);
  padding: 0 24px;
`;

// 引用来源
export const Sources = styled.div`
  margin-top: 6px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  line-height: 1.6;
`;
