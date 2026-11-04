import React, { memo, useCallback } from 'react';
import styled from 'styled-components';
import { PlusOutlined } from '@ant-design/icons';
import { Color } from '../../../../styles/Color';
import { BrowserTab } from '../../types';
import { TAB_BAR_CONFIG } from '../../consts/tabConfig';
import { TabItem } from './TabItem';

/**
 * TabBar 组件属性
 */
interface TabBarProps {
  /** 标签页列表 */
  tabs: BrowserTab[];

  /** 切换标签页 */
  onSwitchTab: (tabId: string) => void;

  /** 关闭标签页 */
  onCloseTab: (tabId: string) => void;

  /** 创建新标签页 */
  onCreateTab: () => void;

  /** 是否为紧凑模式 */
  compact?: boolean;
}

/**
 * 标签栏容器
 */
const TabBarWrapper = styled.div<{ $compact: boolean }>`
  display: flex;
  align-items: center;
  background-color: ${(props) => (props.$compact ? 'transparent' : Color.EdgeChromeBackground)};
  height: ${(props) => (props.$compact ? '100%' : `${TAB_BAR_CONFIG.HEIGHT}px`)};
  padding: ${(props) => (props.$compact ? '0' : TAB_BAR_CONFIG.PADDING)};
  gap: 4px;
  overflow: hidden;
  min-width: 0;
  max-width: 100%;

  &::-webkit-scrollbar {
    height: 4px;
  }

  &::-webkit-scrollbar-thumb {
    background-color: ${Color.EdgeWhiteAlpha20};
    border-radius: 2px;
  }

  &::-webkit-scrollbar-track {
    background-color: transparent;
  }
`;

/**
 * 标签页列表容器
 */
const TabList = styled.div`
  display: flex;
  align-items: flex-end;
  gap: 4px;
  overflow-x: auto;
  min-width: 0;
  max-width: 100%;
  height: 100%;
`;

/**
 * 新建标签页按钮
 */
const NewTabButton = styled.button`
  -webkit-app-region: no-drag;
  width: 28px;
  height: 28px;
  border-radius: 6px;
  background-color: transparent;
  color: ${Color.White};
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.2s ease;
  border: none;
  flex-shrink: 0;

  &:hover {
    background-color: ${Color.EdgeWhiteAlpha10};
  }
`;

/**
 * 标签栏组件
 * 负责渲染标签页列表和新建按钮
 */
export const TabBar = memo<TabBarProps>(
  ({ tabs, onSwitchTab, onCloseTab, onCreateTab, compact = false }) => {
    /**
     * 处理新建标签页
     */
    const handleCreateTab = useCallback(() => {
      onCreateTab();
    }, [onCreateTab]);

    return (
      <TabBarWrapper $compact={compact} role="tablist">
        {/* 标签页列表 */}
        <TabList>
          {tabs.map((tab) => (
            <TabItem
              key={tab.id}
              tab={tab}
              onClick={() => onSwitchTab(tab.id)}
              onClose={() => onCloseTab(tab.id)}
            />
          ))}
        </TabList>

        {/* 新建标签页按钮 */}
        <NewTabButton onClick={handleCreateTab} title="新建标签页" aria-label="新建标签页">
          <PlusOutlined style={{ fontSize: 14 }} />
        </NewTabButton>
      </TabBarWrapper>
    );
  },
);

TabBar.displayName = 'TabBar';
