import { Popover } from 'antd';
import React from 'react';
import styled from 'styled-components';
import { ShareFolderKeys, ShareFolderTabOptions } from '../consts/tabs';
import { IconPack } from '../../../components/Icon';
import { HamburgerButton } from '@icon-park/react';

const TaskTabs = styled.div`
  display: flex;
  flex-direction: column;
`;

const TaskTab = styled.div<{ active?: boolean }>`
  color: ${(props) => (props.active ? '#85ABFB' : '#fff')};
  padding: 15px 20px;
  display: flex;
  align-items: center;
  border-radius: 8px;
  cursor: pointer;
  transition: background-color 0.2s;

  &:hover {
    background-color: #e8e8e828;
  }
`;

const MenuItem = styled.div<{ active?: boolean }>`
  width: 40px;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 15px;
  border-radius: 8px;
  cursor: pointer;
  transition: all 1s ease;
  &:hover {
    background-color: #444;
  }
`;

// 菜单图标组件x
const MenuIcon = styled.span`
  color: white;
  font-size: 20px;
`;

interface SidebarMenuPopoverMenuProps {
  activeTab: ShareFolderKeys;
  onTabChange: (tab: ShareFolderKeys) => void;
}

// 弹出菜单组件
export const SidebarMenuPopoverMenu = ({
  activeTab,
  onTabChange,
}: SidebarMenuPopoverMenuProps) => {
  return (
    <Popover
      placement="right"
      content={
        <TaskTabs>
          {ShareFolderTabOptions.map((tab) => {
            return (
              <TaskTab
                key={tab.value}
                active={activeTab === tab.value}
                onClick={() => onTabChange(tab.value)}
              >
                {tab.label}
              </TaskTab>
            );
          })}
        </TaskTabs>
      }
      color="#222"
    >
      <MenuItem>
        <MenuIcon>
          <IconPack Comp={HamburgerButton} size={20} />
        </MenuIcon>
      </MenuItem>
    </Popover>
  );
};
