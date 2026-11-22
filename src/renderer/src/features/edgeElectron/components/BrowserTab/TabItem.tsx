import React, { memo, useCallback } from 'react';
import styled from 'styled-components';
import { CloseOutlined } from '@ant-design/icons';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { BrowserTab } from '../../types';
import { TAB_CONFIG } from '../../consts/tabConfig';

/**
 * TabItem 组件属性
 */
interface TabItemProps {
  /** 标签页数据 */
  tab: BrowserTab;

  /** 点击事件 */
  onClick: () => void;

  /** 关闭事件 */
  onClose: () => void;
}

/**
 * 标签页项容器
 */
const TabItemWrapper = styled.div<{ $isActive: boolean }>`
  -webkit-app-region: no-drag;
  display: flex;
  align-items: center;
  min-width: ${TAB_CONFIG.MIN_WIDTH}px;
  max-width: ${TAB_CONFIG.MAX_WIDTH}px;
  height: 30px;
  padding: ${TAB_CONFIG.PADDING};
  background-color: ${(props) => (props.$isActive ? Color.EdgeToolbarBackground : 'transparent')};
  border-radius: 8px 8px 0 0;
  cursor: pointer;
  transition: all 0.2s ease;
  position: relative;

  &:hover {
    background-color: ${(props) =>
      props.$isActive ? Color.EdgeToolbarBackground : Color.EdgeWhiteAlpha06};
  }
`;

/**
 * 标签页图标
 */
const TabFavicon = styled.img`
  width: 16px;
  height: 16px;
  margin-right: 8px;
  border-radius: 2px;
`;

/**
 * 标签页标题
 */
const TabTitle = styled.span`
  flex: 1;
  font-size: ${FontSize.Small};
  color: ${Color.White};
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-right: 8px;
`;

/**
 * 关闭按钮
 */
const CloseButton = styled.button`
  width: 16px;
  height: 16px;
  border-radius: 4px;
  background-color: transparent;
  color: ${Color.White};
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
  transition: all 0.2s ease;
  border: none;
  cursor: pointer;

  ${TabItemWrapper}:hover & {
    opacity: 1;
  }

  &:hover {
    background-color: ${Color.EdgeWhiteAlpha10};
  }
`;

/**
 * 加载指示器
 */
const LoadingIndicator = styled.div`
  width: 16px;
  height: 16px;
  margin-right: 8px;
  border: 2px solid ${Color.EdgeWhiteAlpha30};
  border-top-color: ${Color.White};
  border-radius: 50%;
  animation: spin 0.8s linear infinite;

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
`;

/**
 * 标签页项组件
 * 负责渲染单个标签页
 */
export const TabItem = memo<TabItemProps>(({ tab, onClick, onClose }) => {
  /**
   * 处理点击事件
   */
  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onClick();
    },
    [onClick],
  );

  /**
   * 处理关闭事件
   */
  const handleClose = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onClose();
    },
    [onClose],
  );

  return (
    <TabItemWrapper
      $isActive={tab.isActive}
      onClick={handleClick}
      role="tab"
      aria-selected={tab.isActive}
      title={tab.title}
      data-tab-id={tab.id}
      data-tab-url={tab.url}
      data-tab-title={tab.title}
      data-tab-loading={tab.isLoading ? 'true' : 'false'}
    >
      {/* 加载指示器或图标 */}
      {tab.isLoading ? (
        <LoadingIndicator />
      ) : (
        tab.favicon && <TabFavicon src={tab.favicon} alt={tab.title} />
      )}

      {/* 标题 */}
      <TabTitle>{tab.title}</TabTitle>

      {/* 关闭按钮 */}
      <CloseButton onClick={handleClose} title="关闭标签页" aria-label="关闭标签页">
        <CloseOutlined style={{ fontSize: 10 }} />
      </CloseButton>
    </TabItemWrapper>
  );
});

TabItem.displayName = 'TabItem';
