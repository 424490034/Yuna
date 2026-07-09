import React, { memo, useCallback } from 'react';
import styled from 'styled-components';
import { PlayListItem } from '../consts/types';

interface PlayListTabsProps {
  playList: PlayListItem[];
  selectedId: string;
  onSelect: (id: string) => void;
}

/** 壁纸播放列表页签，使用 memo 避免父组件状态变化时不必要的重渲染 */
export const PlayListTabs = memo(function PlayListTabs({
  playList,
  selectedId,
  onSelect,
}: PlayListTabsProps) {
  // info 选择播放列表
  const handleSelect = useCallback(
    (id: string) => {
      onSelect(id);
    },
    [onSelect],
  );

  return (
    <TabsWrap>
      {playList.map((item) => {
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
    </TabsWrap>
  );
});

const TabsWrap = styled.div`
  padding: 0 24px;
  display: flex;
  gap: 32px;
  overflow-x: auto;
  margin-bottom: 16px;
  border-bottom: 1px solid var(--theme-window-border);
`;

const TabButton = styled.button<{ $selected: boolean }>`
  position: relative;
  border: 0;
  padding: 16px 0;
  color: ${({ $selected }) => ($selected ? 'var(--theme-window-text-primary)' : 'var(--theme-window-text-secondary)')};
  background: transparent;
  font-size: 15px;
  font-weight: ${({ $selected }) => ($selected ? 500 : 400)};
  cursor: pointer;
  transition:
    color 0.18s ease,
    transform 0.18s ease;

  &:hover {
    color: var(--theme-window-text-primary);
    transform: translateY(-1px);
  }
`;

const TabIndicator = styled.div`
  position: absolute;
  bottom: 0;
  left: 0;
  width: 100%;
  height: 3px;
  border-radius: 3px 3px 0 0;
  background: linear-gradient(90deg, var(--theme-accent), color-mix(in srgb, var(--theme-accent) 48%, white));
`;
