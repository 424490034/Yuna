/**
 * ReWorkspace 的样式组件。
 */

import styled from 'styled-components';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';

// 新建窗口字段
export const CreateField = styled.label`
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 8px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 新建窗口行
export const CreateRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 容器
export const Wrap = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: ${theme.background};
`;

// 会话视图主对话圆角外框
export const ChatCardFrame = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  margin: 0 22px;
  border: 1px solid ${theme.border};
  border-radius: 24px;
  background: ${theme.panel};
  overflow: hidden;
`;

// 顶栏
export const Header = styled.header`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin: 12px 22px 12px;
  padding: 12px 16px;
  border: 1px solid ${theme.border};
  border-radius: 20px;
  background: ${theme.panel};
`;

// 标题
export const Title = styled.div`
  flex: 1;
  min-width: 0;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-sm);
  font-weight: var(--void-font-weight-semibold);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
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
  max-width: 820px;
  margin: 0 auto;
  padding: 16px 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

// 消息气泡
export const Bubble = styled.div<{ $role: string }>`
  max-width: 820px;
  padding: 10px 14px;
  border-radius: var(--void-radius-md);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.7;
  font-size: var(--void-font-size-sm);
  color: ${theme.textPrimary};
  background: ${(p) => (p.$role === 'user' ? theme.selected : theme.panel)};
  border: 1px solid ${theme.borderSoft};
  align-self: ${(p) => (p.$role === 'user' ? 'flex-end' : 'flex-start')};
`;

// 工具调用
export const ToolBox = styled.div`
  max-width: 820px;
  padding: 6px 10px;
  border-radius: var(--void-radius-sm);
  border: 1px dashed ${theme.border};
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 200px;
  overflow-y: auto;
`;

// 空状态
export const Empty = styled.div`
  margin: auto;
  max-width: 560px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
  text-align: center;
  line-height: 1.7;
`;

// 输入区
export const Composer = styled.div`
  margin: 12px 22px 16px;
  padding: 10px 12px;
  border: 1px solid ${theme.border};
  border-radius: 20px;
  background: ${theme.panel};
`;

// 输入行内嵌样式
export const ComposerInputWrap = styled.div`
  display: flex;
  align-items: flex-end;
  gap: 10px;
`;

// 输入居中列
export const ComposerColumn = styled.div`
  width: 100%;
  max-width: 820px;
  margin: 0 auto;
  display: flex;
  align-items: flex-end;
  gap: 8px;
`;

// 错误
export const ErrorText = styled.div`
  color: ${theme.danger};
  font-size: var(--void-font-size-xs);
  padding: 0 24px;
`;

// 提示
export const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 会话行
export const Row = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-sm);
`;

// 滚动区
export const Scroll = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
`;

// 居中列
export const Column = styled.div`
  max-width: 1120px;
  width: 100%;
  margin: 0 auto;
  padding: 16px 24px 28px;
  display: flex;
  flex-direction: column;
  gap: 14px;
`;

// 页头
export const PageHead = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

// 页标题
export const PageTitle = styled.h1`
  margin: 0;
  color: ${theme.textPrimary};
  font-size: 26px;
  font-weight: 700;
  letter-spacing: -0.4px;
`;

// 页说明
export const PageDesc = styled.div`
  color: ${theme.textMuted};
  font-size: 13px;
  line-height: 1.6;
`;

// 工具状态行
export const ToolRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 状态点
export const Dot = styled.span<{ $ok: boolean }>`
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
  background: ${(p) => (p.$ok ? theme.success : theme.textMuted)};
`;

// 卡片
export const Card = styled.section`
  border: 1px solid ${theme.border};
  border-radius: 24px;
  background: ${theme.panel};
  padding-bottom: 10px;
`;

// 卡片头
export const CardHead = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 18px 8px;
`;

// 卡片标题
export const CardTitle = styled.div`
  color: ${theme.textPrimary};
  font-size: 16px;
  font-weight: 600;
  letter-spacing: 0.04em;
`;

// 卡片计数
export const CardMeta = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 会话行
export const SessionRow = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0 12px 8px;
  padding: 12px 16px;
  border: 1px solid ${theme.borderSoft};
  border-radius: 16px;
  background: ${theme.background};
  transition: background 0.15s ease;

  &:hover {
    background: ${theme.hover};
  }
`;

// 会话主体
export const SessionMain = styled.div`
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

// 会话标题
export const SessionTitle = styled.div`
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-sm);
  font-weight: var(--void-font-weight-semibold);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// 会话元信息
export const SessionMeta = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;
