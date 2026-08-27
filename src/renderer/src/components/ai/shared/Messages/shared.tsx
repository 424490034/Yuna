// info Messages 共享样式组件 — 消息列表、气泡、间距等基础布局
import styled from 'styled-components';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

// info 消息列表容器
export const MessagesContainer = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 10px 0;
`;

// info 消息气泡基础样式
export const MessageBubble = styled.div<{
  role: 'user' | 'assistant' | 'system';
}>`
  display: flex;
  flex-direction: column;
  max-width: 85%;
  padding: 10px 14px;
  border-radius: 10px;
  font-size: ${FontSize.Medium};
  line-height: 1.6;

  ${({ role }) =>
    role === 'user'
      ? `
    align-self: flex-end;
    background: var(--primary);
    color: var(--text-on-primary);
    border-bottom-right-radius: 4px;
  `
      : `
    align-self: flex-start;
    background: var(--card);
    color: var(--text-primary);
    border: 0.5px solid var(--border-color);
    border-bottom-left-radius: 4px;
  `}
`;

// info 消息分组容器
export const GroupContainer = styled.div`
  display: flex;
  flex-direction: column;
  padding: 8px 16px;
`;

// info 消息头部容器
export const HeaderContainer = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
  padding: 0 16px;
`;

// info 角色标签
export const RoleLabel = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: var(--text-secondary);
`;

// info 时间标签
export const TimeLabel = styled.span`
  font-size: ${FontSize.XSmall};
  color: var(--text-desc);
`;

// info 模型标签
export const ModelBadge = styled.span`
  font-size: ${FontSize.XSmall};
  color: var(--primary);
  background: var(--primary-light);
  padding: 2px 8px;
  border-radius: 6px;
`;

// info 操作菜单容器
export const MenubarContainer = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 16px;
  opacity: 0;
  transition: opacity 0.2s ease;

  &:hover {
    opacity: 1;
  }
`;

// info 代码块容器（背景用 muted 中性色，保证两套主题下头部文字对比度）
export const CodeBlockContainer = styled.div`
  position: relative;
  margin: 8px 0;
  border-radius: 10px;
  overflow: hidden;
  background: var(--muted);
  border: 0.5px solid var(--border-color);
`;

// info 代码块头部（语言 + 复制按钮）
export const CodeBlockHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  background: rgba(255, 255, 255, 0.1);
`;

// info 代码块语言标签
export const CodeLanguage = styled.span`
  font-size: ${FontSize.XSmall};
  color: var(--text-desc);
`;

// info 复制按钮
export const CopyButton = styled.button`
  background: transparent;
  border: none;
  color: var(--text-desc);
  cursor: pointer;
  font-size: ${FontSize.Small};
  padding: 2px 6px;
  border-radius: 6px;

  &:hover {
    color: var(--text-primary);
    background: rgba(255, 255, 255, 0.2);
  }
`;

// info 工具调用卡片容器
export const ToolCard = styled.div`
  margin: 8px 0;
  padding: 10px 12px;
  border-radius: 8px;
  border: 0.5px solid var(--border-color);
  background: var(--background-secondary);
`;

// info 工具名称标签
export const ToolName = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: var(--text-primary);
`;

// info 引用列表容器
export const CitationsContainer = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 4px 0;
`;

// info 引用项
export const CitationItem = styled.a`
  font-size: ${FontSize.XSmall};
  color: var(--primary);
  text-decoration: none;
  padding: 2px 8px;
  border-radius: 6px;
  background: var(--primary-light);

  &:hover {
    text-decoration: underline;
  }
`;

// info 虚拟列表容器
export const VirtualListContainer = styled.div`
  flex: 1;
  overflow: hidden;
`;

// info 加载更多指示器
export const LoadMoreContainer = styled.div`
  display: flex;
  justify-content: center;
  padding: 12px;
`;

// info 滚动到底部按钮
export const ScrollToBottomButton = styled.button`
  position: absolute;
  bottom: 16px;
  right: 24px;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: 0.5px solid var(--border-color);
  background: var(--card);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 1px 5px var(--shadow-color);

  &:hover {
    background: var(--background-secondary);
  }
`;

// info 系统提示容器
export const PromptContainer = styled.div`
  display: flex;
  justify-content: center;
  padding: 12px 16px;
`;

// info 系统提示文本
export const PromptText = styled.div`
  font-size: ${FontSize.Small};
  color: var(--text-desc);
  text-align: center;
  max-width: 70%;
`;
