import React from 'react';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';

// info 侧边栏会话项类型
export interface SidebarConversationItem {
  key: string;
  label: string;
  children?: never;
}

const SidebarWrapper = styled.div`
  width: 220px;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: ${Color.CardBg};
  border-right: 1px solid ${Color.BorderColor};
`;

const SidebarHeader = styled.div`
  padding: 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
`;

const AddButton = styled.button`
  width: 28px;
  height: 28px;
  border-radius: 6px;
  border: none;
  background: ${Color.PrimaryLight};
  color: ${Color.TextPrimary};
  cursor: pointer;
  font-size: 16px;
  display: flex;
  align-items: center;
  justify-content: center;

  &:hover {
    background: ${Color.Primary};
    color: #fff;
  }
`;

const ConversationList = styled.div`
  flex: 1;
  overflow-y: auto;
  padding: 0 8px;
`;

interface ConversationItemProps {
  $active: boolean;
}

const ConversationItem = styled.div<ConversationItemProps>`
  padding: 8px 12px;
  margin: 2px 0;
  border-radius: 6px;
  cursor: pointer;
  font-size: 13px;
  color: ${(props) => (props.$active ? Color.TextPrimary : Color.TextDesc)};
  background: ${(props) => (props.$active ? Color.PrimaryLight : 'transparent')};
  display: flex;
  align-items: center;
  justify-content: space-between;

  &:hover {
    background: ${(props) =>
      props.$active ? Color.PrimaryLight : Color.BorderColor};
  }
`;

const DeleteBtn = styled.span`
  opacity: 0;
  font-size: 14px;
  color: ${Color.TextDesc};
  cursor: pointer;
  ${ConversationItem}:hover & {
    opacity: 1;
  }
  &:hover {
    color: ${Color.Error};
  }
`;

interface SidebarProps {
  conversations: SidebarConversationItem[];
  activeKey?: string;
  onActiveChange: (key: string) => void;
  onAddConversation: () => void;
  onDeleteConversation: (key: string) => void;
  onRenameConversation?: (key: string, name: string) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  conversations,
  activeKey,
  onActiveChange,
  onAddConversation,
  onDeleteConversation,
}) => {
  return (
    <SidebarWrapper>
      <SidebarHeader>
        <span style={{ fontSize: 14, fontWeight: 600, color: Color.TextColor }}>
          对话历史
        </span>
        <AddButton onClick={onAddConversation} title="新建对话">
          +
        </AddButton>
      </SidebarHeader>
      <ConversationList>
        {conversations.map((item) => (
          <ConversationItem
            key={item.key}
            $active={item.key === activeKey}
            onClick={() => onActiveChange(item.key)}
          >
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
              {item.label}
            </span>
            <DeleteBtn
              onClick={(e) => {
                e.stopPropagation();
                onDeleteConversation(item.key);
              }}
            >
              ×
            </DeleteBtn>
          </ConversationItem>
        ))}
      </ConversationList>
    </SidebarWrapper>
  );
};