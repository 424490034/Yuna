import { Tooltip } from 'antd';
import React, {
  FunctionComponent,
  useCallback,
  useMemo,
  useState,
} from 'react';
import styled from 'styled-components';
import { IconPack } from '../../../components/Icon';
import { Popover } from '../../../components/Popover';
// info 浮层挂当前窗口容器，避免多窗口场景被其他窗口遮挡
import { getAiWindowContainer } from '../../../utils/windowContainer';
import {
  AiKeys,
  AiSettingKeys,
  AiSettingTabOptions,
  AiTabOptions,
} from '../consts/tabs';
import {
  Api,
  ApiApp,
  AppStore,
  BookOpen,
  LaptopComputer,
  FileCode,
  MessageSearch,
  People,
  Robot,
  Security,
  Setting,
  Terminal,
  Translate,
  VoiceOne,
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

// info 设置 Popover 内的菜单项样式
const SettingMenuItem = styled.div<{ $active?: boolean }>`
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 16px;
  cursor: pointer;
  border-radius: 6px;
  color: ${(props) => (props.$active ? '#85ABFB' : '#fff')};
  &:hover {
    background-color: rgba(133, 171, 251, 0.15);
  }
`;

const SettingMenuIcon = styled.span<{ $active?: boolean }>`
  color: ${(props) => (props.$active ? '#85ABFB' : '#fff')};
  font-size: 18px;
  display: flex;
  align-items: center;
`;

const SettingMenuLabel = styled.span`
  font-size: 14px;
  white-space: nowrap;
`;

const SettingMenuList = styled.div`
  display: flex;
  flex-direction: column;
  padding: 6px;
  background-color: #222;
  border-radius: 8px;
`;

const IconMap: Record<
  AiKeys,
  React.ComponentType<{ size?: string | number }>
> = {
  [AiKeys.OperatingFloor]: MessageSearch,
  [AiKeys.Media]: VoiceOne,
  [AiKeys.CodeCli]: Terminal,
  [AiKeys.KnowledgeBase]: BookOpen,
  [AiKeys.Console]: MessageSearch,
  [AiKeys.ToolsManager]: Api,
  [AiKeys.PromptManager]: FileCode,
  [AiKeys.AgentManager]: People,
  [AiKeys.SkillManager]: ApiApp,
  [AiKeys.McpManager]: Api,
  [AiKeys.FeatureSettings]: AppStore,
  [AiKeys.Channels]: Robot,
  [AiKeys.Gateway]: Security,
  [AiKeys.TraceSettings]: Setting,
  [AiKeys.LocalModel]: LaptopComputer,
  [AiKeys.Translate]: Translate,
};

interface SidebarMenuProps {
  activeTab: AiKeys;
  onTabChange: (tab: AiKeys) => void;
}

export const SidebarMenu = ({ activeTab, onTabChange }: SidebarMenuProps) => {
  // info 主菜单项（业务功能）
  const tabs = useMemo(() => AiTabOptions, []);
  // info 设置 Popover 内的菜单项（配置类功能）
  const settingTabs = useMemo(() => AiSettingTabOptions, []);
  // info 设置 Popover 开关状态
  const [settingsOpen, setSettingsOpen] = useState(false);

  // info 设置 icon 高亮态：当前激活 tab 属于配置类时高亮
  const settingsActive = AiSettingKeys.has(activeTab);

  const handleTabChange = useCallback(
    (tab: AiKeys) => {
      onTabChange(tab);
    },
    [onTabChange],
  );

  // info 点击设置 Popover 内菜单项：切换主内容区并关闭 Popover
  const handleSettingSelect = useCallback(
    (tab: AiKeys) => {
      onTabChange(tab);
      setSettingsOpen(false);
    },
    [onTabChange],
  );

  // info 设置 Popover 内容（垂直菜单列表）
  const settingContent = (
    <SettingMenuList>
      {settingTabs.map((tab) => {
        const active = activeTab === tab.value;
        const IconComp = IconMap[tab.value] ?? AppStore;
        return (
          <SettingMenuItem
            key={tab.value}
            $active={active}
            onClick={() => handleSettingSelect(tab.value)}
          >
            <SettingMenuIcon $active={active}>
              <IconPack
                Comp={IconComp as FunctionComponent<IIconProps>}
                size={18}
              />
            </SettingMenuIcon>
            <SettingMenuLabel>{tab.label}</SettingMenuLabel>
          </SettingMenuItem>
        );
      })}
    </SettingMenuList>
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

      {/* 设置 icon：点击弹出 Popover，垂直展示 5 个配置类菜单项 */}
      <Popover
        content={settingContent}
        trigger="click"
        placement="rightTop"
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        zIndex={1050}
        getPopupContainer={() => getAiWindowContainer()}
        styles={{ container: { padding: 0, background: 'transparent' } }}
      >
        <MenuItem $active={settingsActive}>
          <MenuIcon $active={settingsActive}>
            <IconPack
              Comp={Setting as FunctionComponent<IIconProps>}
              size={20}
            />
          </MenuIcon>
        </MenuItem>
      </Popover>
    </MenuList>
  );
};