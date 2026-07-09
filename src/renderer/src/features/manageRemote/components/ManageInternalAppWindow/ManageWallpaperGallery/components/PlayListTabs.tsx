import React, { memo, useCallback } from 'react';
import styled from 'styled-components';
import type { PlayListItem } from '../hooks/useWallpaperData';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';

// info 播放列表Tabs属性
interface PlayListTabsProps {
  // info 播放列表数据
  playList: PlayListItem[];
  // info 当前选中的列表id
  selectedId: string;
  // info 选择列表回调
  onSelect: (id: string) => void;
}

// info 播放列表Tabs组件
export const PlayListTabs = memo(function PlayListTabs({
  playList,
  selectedId,
  onSelect,
}: PlayListTabsProps) {
  // info 处理列表选择
  const handleSelect = useCallback(
    (id: string) => onSelect(id),
    [onSelect],
  );

  return (
    <TabsWrap>
      <TabsScroll>
        {playList.map((item) => {
          // info 是否选中当前列表
          const isSelected = selectedId === String(item.id);
          return (
            <TabButton
              key={item.id}
              type="button"
              $selected={isSelected}
              onClick={() => handleSelect(String(item.id))}
            >
              {item.name}
              {isSelected ? <TabIndicator /> : null}
            </TabButton>
          );
        })}
      </TabsScroll>
    </TabsWrap>
  );
});

// info Tabs外层容器（含底部边框）
const TabsWrap = styled.div`
  border-bottom: 1px solid var(--theme-window-border, rgba(0, 0, 0, 0.08));
  padding: 0 24px;
`;

// info Tabs横向滚动容器
const TabsScroll = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: thin;
  -webkit-overflow-scrolling: touch;
  &::-webkit-scrollbar {
    height: 4px;
  }
  &::-webkit-scrollbar-thumb {
    background: var(--theme-window-border, rgba(0, 0, 0, 0.15));
    border-radius: 2px;
  }
`;

// info 单个Tab按钮
const TabButton = styled.button<{ $selected: boolean }>`
  position: relative;
  flex-shrink: 0;
  padding: 10px 16px 12px;
  font-size: ${FontSize.Medium};
  font-weight: ${(p) => (p.$selected ? FontWeight.SemiBold : FontWeight.Regular)};
  color: ${(p) =>
    p.$selected
      ? 'var(--theme-window-text-primary, #1a1a1a)'
      : 'var(--theme-window-text-secondary, #888)'};
  background: transparent;
  border: none;
  cursor: pointer;
  white-space: nowrap;
  transition: color 0.2s ease, opacity 0.2s ease;
  &:hover {
    color: var(--theme-window-text-primary, #333);
    opacity: 0.85;
  }
`;

// info 选中态底部指示条
const TabIndicator = styled.span`
  position: absolute;
  bottom: -1px;
  left: 16px;
  right: 16px;
  height: 3px;
  border-radius: 2px;
  background: linear-gradient(
    90deg,
    var(--theme-window-accent, #007aff),
    var(--theme-window-accent-2, #5856d6)
  );
`;
