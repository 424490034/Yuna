import { KeyboardEvent, MouseEvent, memo, useCallback } from 'react';
import styled from 'styled-components';
import { DesktopAppViewMode } from '../../../../../providers';
import { FontSize } from '../../../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../../../styles/FontWeight';
import { CommonFileItem } from '../../../../../../../../../apis/commonFiles';
import { CommonFilesPreviewIcon } from './CommonFilesPreviewIcon';

// info 获取文件图标尺寸
const getCommonFileIconSize = (viewMode: DesktopAppViewMode): number => {
  if (viewMode === 'extraLarge') return 100;
  if (viewMode === 'large') return 78;
  if (viewMode === 'small') return 34;

  return 58;
};

// info 文件项组件参数
export type CommonFilesItemProps = {
  item: CommonFileItem;
  index: number;
  viewMode: DesktopAppViewMode;
  selected: boolean;
  onSelect: (item: CommonFileItem) => void;
  onOpen: (item: CommonFileItem) => void;
  onContextMenu: (
    event: MouseEvent<HTMLButtonElement>,
    item: CommonFileItem,
  ) => void;
};

// info 常用文件项自定义比较函数，仅比较关键字段避免排序后引用变化导致无效重渲染
const areCommonFilesItemPropsEqual = (
  prev: CommonFilesItemProps,
  next: CommonFilesItemProps,
): boolean => {
  return (
    prev.item.id === next.item.id &&
    prev.selected === next.selected &&
    prev.viewMode === next.viewMode &&
    prev.item.iconPath === next.item.iconPath &&
    prev.item.name === next.item.name &&
    prev.item.ext === next.item.ext &&
    prev.item.mediaKind === next.item.mediaKind &&
    prev.item.previewPath === next.item.previewPath
  );
};

// info 常用文件项卡片
export const CommonFilesItem = memo(function CommonFilesItem({
  item,
  index: _index,
  viewMode,
  selected,
  onSelect,
  onOpen,
  onContextMenu,
}: CommonFilesItemProps) {
  const iconSize = getCommonFileIconSize(viewMode);

  // info 点击选中文件项
  const handleSelect = useCallback(() => {
    onSelect(item);
  }, [item, onSelect]);

  // info 双击打开文件项
  const handleOpen = useCallback(() => {
    onOpen(item);
  }, [item, onOpen]);

  // info 键盘打开文件项
  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;

      event.preventDefault();
      onOpen(item);
    },
    [item, onOpen],
  );

  // info 打开右键菜单
  const handleContextMenu = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.stopPropagation();
      onContextMenu(event, item);
    },
    [item, onContextMenu],
  );

  return (
    <ItemButton
      type="button"
      role="listitem"
      onClick={handleSelect}
      onDoubleClick={handleOpen}
      onKeyDown={handleKeyDown}
      onContextMenu={handleContextMenu}
      $viewMode={viewMode}
      $selected={selected}
    >
      <IconFrame $viewMode={viewMode}>
        <CommonFilesPreviewIcon item={item} iconSize={iconSize} fill />
      </IconFrame>
      <FileName>{item.name}</FileName>
    </ItemButton>
  );
}, areCommonFilesItemPropsEqual);

const ItemButton = styled.button<{
  $viewMode: DesktopAppViewMode;
  $selected: boolean;
}>`
  width: ${({ $viewMode }) => {
    if ($viewMode === 'extraLarge') return '164px';
    if ($viewMode === 'large') return '138px';
    if ($viewMode === 'small') return '88px';

    return '124px';
  }};
  border: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  border-radius: 18px;
  color: var(--theme-window-text-primary);
  background: ${({ $selected }) =>
    $selected ? 'rgba(92, 166, 255, 0.28)' : 'transparent'};
  box-shadow: ${({ $selected }) =>
    $selected ? '0 0 0 1px rgba(255, 255, 255, 0.32)' : 'none'};
  cursor: pointer;
  user-select: none;
  transform-origin: center center;
  transition:
    transform 0.18s ease,
    opacity 0.18s ease;

  &:hover {
    transform: translateY(-2px) scale(1.04);
  }

  &:active {
    transform: scale(0.96);
  }

  &:focus-visible {
    border-radius: 18px;
    box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.5);
    outline: none;
  }

  @media (prefers-reduced-motion: reduce) {
    transition: none;

    &:hover,
    &:active {
      transform: none;
    }
  }
`;

const IconFrame = styled.div<{ $viewMode: DesktopAppViewMode }>`
  position: relative;
  width: ${({ $viewMode }) => {
    if ($viewMode === 'extraLarge') return '118px';
    if ($viewMode === 'large') return '94px';
    if ($viewMode === 'small') return '46px';

    return '76px';
  }};
  height: ${({ $viewMode }) => {
    if ($viewMode === 'extraLarge') return '118px';
    if ($viewMode === 'large') return '94px';
    if ($viewMode === 'small') return '46px';

    return '76px';
  }};
  border-radius: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  background: var(--theme-window-surface-soft);
  box-shadow:
    0 18px 36px rgba(0, 0, 0, 0.18),
    inset 0 1px 0 rgba(255, 255, 255, 0.18);

  &::after {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: linear-gradient(
      135deg,
      rgba(255, 255, 255, 0.3),
      transparent 62%
    );
    content: '';
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.18s ease;
  }

  ${ItemButton}:hover &::after {
    opacity: 1;
  }
`;

const FileName = styled.span`
  width: 100%;
  min-height: 36px;
  display: -webkit-box;
  overflow: hidden;
  color: var(--theme-window-text-primary);
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  line-height: 18px;
  text-align: center;
  text-shadow: 0 1px 4px var(--theme-window-shadow);
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
`;
