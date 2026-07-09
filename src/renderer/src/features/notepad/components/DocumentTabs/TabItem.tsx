import React, { memo, useCallback } from 'react';
import styled from 'styled-components';
import { CloseOutlined } from '@ant-design/icons';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { NotepadTab } from '../../types/document';
import { TAB_CONFIG } from '../../consts/tab';

/**
 * TabItem 组件属性
 */
interface TabItemProps {
  /** 标签页数据 */
  tab: NotepadTab;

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
  height: ${TAB_CONFIG.HEIGHT}px;
  padding: ${TAB_CONFIG.PADDING};
  background-color: ${(props) =>
    props.$isActive ? Color.EdgeToolbarBackground : 'transparent'};
  border-radius: 6px 6px 0 0;
  cursor: pointer;
  transition: background-color 0.15s ease;
  flex-shrink: 0;

  &:hover {
    background-color: ${(props) =>
      props.$isActive ? Color.EdgeToolbarBackground : Color.EdgeWhiteAlpha06};
  }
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
  margin-right: 6px;
`;

/**
 * 未保存标记
 */
const DirtyDot = styled.span`
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background-color: ${Color.Warning};
  margin-right: 6px;
  flex-shrink: 0;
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
  transition: opacity 0.15s ease;
  border: none;
  cursor: pointer;
  flex-shrink: 0;

  ${TabItemWrapper}:hover & {
    opacity: 1;
  }

  &:hover {
    background-color: ${Color.EdgeWhiteAlpha10};
  }
`;

/**
 * 标签页项组件
 */
export const TabItem = memo<TabItemProps>(({ tab, onClick, onClose }) => {
  /** 处理点击 */
  const handleClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    onClick();
  }, [onClick]);

  /** 处理关闭 */
  const handleClose = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    onClose();
  }, [onClose]);

  return (
    <TabItemWrapper
      $isActive={tab.isActive}
      onClick={handleClick}
      role="tab"
      aria-selected={tab.isActive}
      title={tab.title}
    >
      {tab.isDirty && <DirtyDot />}
      <TabTitle>{tab.title}</TabTitle>
      <CloseButton onClick={handleClose} aria-label="关闭标签页">
        <CloseOutlined style={{ fontSize: 10 }} />
      </CloseButton>
    </TabItemWrapper>
  );
});

TabItem.displayName = 'TabItem';
