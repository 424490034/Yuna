import { Tooltip } from 'antd';
import React, {
  FunctionComponent,
  useCallback,
  useMemo,
} from 'react';
import styled from 'styled-components';
import { IconPack } from '../../../components/Icon';
import { AiKeys, AiTabOptions } from '../consts/tabs';
import {
  Api,
  ApiApp,
  AppStore,
  BookOpen,
  LaptopComputer,
  Terminal,
} from '@icon-park/react';
import { IIconProps } from '@icon-park/react/lib/runtime';

const MenuList = styled.div`
  display: flex;
  flex-direction: column;
`;

const MenuItem = styled.div<{ $active?: boolean }>`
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
  ${(props) => (props.$active ? 'background-color: #444;' : '')}
`;

const MenuIcon = styled.span<{ $active?: boolean }>`
  color: ${(props) => (props.$active ? '#85ABFB' : '#fff')};
  font-size: 20px;
`;

const IconMap: Record<
  AiKeys,
  React.ComponentType<{ size?: string | number }>
> = {
  [AiKeys.CodeCli]: Terminal,
  [AiKeys.KnowledgeBase]: BookOpen,
  [AiKeys.SkillManager]: ApiApp,
  [AiKeys.McpManager]: Api,
  [AiKeys.LocalModel]: LaptopComputer,
};

interface SidebarMenuProps {
  activeTab: AiKeys;
  onTabChange: (tab: AiKeys) => void;
}

export const SidebarMenu = ({ activeTab, onTabChange }: SidebarMenuProps) => {
  // info 主菜单项（业务功能平铺）
  const tabs = useMemo(() => AiTabOptions, []);

  // info 切换主内容区 tab
  const handleTabChange = useCallback(
    (tab: AiKeys) => {
      onTabChange(tab);
    },
    [onTabChange],
  );

  return (
    <MenuList>
      {tabs.map((tab) => {
        const active = activeTab === tab.value;
        const IconComp = IconMap[tab.value] ?? AppStore;

        return (
          <Tooltip
            key={tab.value}
            placement="right"
            title={tab.label}
            color="#222"
          >
            <MenuItem
              $active={active}
              onClick={() => handleTabChange(tab.value)}
            >
              <MenuIcon $active={active}>
                <IconPack
                  Comp={IconComp as FunctionComponent<IIconProps>}
                  size={20}
                />
              </MenuIcon>
            </MenuItem>
          </Tooltip>
        );
      })}
    </MenuList>
  );
};
