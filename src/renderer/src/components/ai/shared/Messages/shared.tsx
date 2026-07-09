// info Messages 共享样式组件 — 消息列表、气泡、间距等基础布局
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

// info 消息列表容器
export const MessagesContainer = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 16px 0;
`;

// info 消息气泡基础样式
export const MessageBubble = styled.div<{ role: 'user' | 'assistant' | 'system' }>`
  display: flex;
  flex-direction: column;
  max-width: 85%;
  padding: 12px 16px;
  border-radius: 12px;
  font-size: ${FontSize.Medium};
  line-height: 1.6;

  ${({ role }) =>
    role === 'user'
      ? `
    align-self: flex-end;
    background: ${Color.Primary};
    color: ${Color.TextOnPrimary};
    border-bottom-right-radius: 4px;
  `
      : `
    align-self: flex-start;
    background: ${Color.Background};
    color: ${Color.TextPrimary};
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
  color: ${Color.TextSecondary};
`;

// info 时间标签
export const TimeLabel = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextDesc};
`;

// info 模型标签
export const ModelBadge = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.Primary};
  background: ${Color.PrimaryLight};
  padding: 2px 6px;
  border-radius: 4px;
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

// info 代码块容器
export const CodeBlockContainer = styled.div`
  position: relative;
  margin: 8px 0;
  border-radius: 8px;
  overflow: hidden;
  background: ${Color.TextColor};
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
  color: ${Color.TextDesc};
`;

// info 复制按钮
export const CopyButton = styled.button`
  background: transparent;
  border: none;
  color: ${Color.TextDesc};
  cursor: pointer;
  font-size: ${FontSize.Small};
  padding: 2px 6px;
  border-radius: 4px;

  &:hover {
    color: ${Color.TextOnPrimary};
    background: rgba(255, 255, 255, 0.2);
  }
`;

// info 工具调用卡片容器
export const ToolCard = styled.div`
  margin: 6px 0;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid ${Color.BorderColor};
  background: ${Color.BackgroundSecondary};
`;

// info 工具名称标签
export const ToolName = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextDarkGray};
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
  color: ${Color.Primary};
  text-decoration: none;
  padding: 2px 8px;
  border-radius: 4px;
  background: ${Color.PrimaryLight};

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
  border: 1px solid ${Color.BorderColor};
  background: ${Color.White};
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);

  &:hover {
    background: ${Color.BackgroundSecondary};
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
  color: ${Color.TextDesc};
  text-align: center;
  max-width: 70%;
`;
