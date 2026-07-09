import React, { memo, useCallback } from 'react';
import styled from 'styled-components';
import { PlusOutlined } from '@ant-design/icons';
import { Color } from '../../../../styles/Color';
import { NotepadTab } from '../../types/document';
import { TabItem } from './TabItem';

/**
 * TabBar 组件属性
 */
interface TabBarProps {
  /** 标签页列表 */
  tabs: NotepadTab[];

  /** 切换标签页 */
  onSwitchTab: (tabId: string) => void;

  /** 关闭标签页 */
  onCloseTab: (tabId: string) => void;

  /** 创建新标签页 */
  onCreateTab: () => void;
}

/**
 * 标签列表容器
 */
const TabListWrapper = styled.div`
  display: flex;
  align-items: flex-end;
  gap: 2px;
  overflow-x: auto;
  min-width: 0;
  height: 100%;

  &::-webkit-scrollbar {
    height: 2px;
  }

  &::-webkit-scrollbar-thumb {
    background-color: ${Color.EdgeWhiteAlpha20};
    border-radius: 1px;
  }

  &::-webkit-scrollbar-track {
    background-color: transparent;
  }
`;

/**
 * 新建标签页按钮
 */
const NewTabButton = styled.button`
  -webkit-app-region: no-drag;
  width: 26px;
  height: 26px;
  border-radius: 6px;
  background-color: transparent;
  color: ${Color.White};
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.15s ease;
  border: none;
  flex-shrink: 0;

  &:hover {
    background-color: ${Color.EdgeWhiteAlpha10};
  }
`;

/**
 * 标签栏组件
 */
export const TabBar = memo<TabBarProps>(
  ({ tabs, onSwitchTab, onCloseTab, onCreateTab }) => {
    /** 处理新建 */
    const handleCreate = useCallback(() => {
      onCreateTab();
    }, [onCreateTab]);

    return (
      <>
        <TabListWrapper role="tablist">
          {tabs.map((tab) => (
            <TabItem
              key={tab.id}
              tab={tab}
              onClick={() => onSwitchTab(tab.id)}
              onClose={() => onCloseTab(tab.id)}
            />
          ))}
        </TabListWrapper>
        <NewTabButton
          onClick={handleCreate}
          title="新建标签页"
          aria-label="新建标签页"
        >
          <PlusOutlined style={{ fontSize: 12 }} />
        </NewTabButton>
      </>
    );
  },
);

TabBar.displayName = 'TabBar';
