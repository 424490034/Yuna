import { MouseEvent, useCallback } from 'react';
import styled from 'styled-components';
import { CommonFileItem } from '../../../../../../../../../apis/commonFiles';
import { FontSize } from '../../../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../../../styles/FontWeight';
import { formatCommonFileSize, getCommonFileTypeText } from '../utils/fileMeta';
import { CommonFilesActionButton } from './CommonFilesActionButton';
import { CommonFilesPreviewIcon } from './CommonFilesPreviewIcon';

// info 常用文件平铺视图参数
export type CommonFilesTileViewProps = {
  items: CommonFileItem[];
  selectedPath: string;
  grouped?: boolean;
  onSelect: (item: CommonFileItem) => void;
  onOpen: (item: CommonFileItem) => void;
  onContextMenu: (
    event: MouseEvent<HTMLButtonElement>,
    item: CommonFileItem,
  ) => void;
};

// info 常用文件平铺视图
export const CommonFilesTileView = ({
  items,
  selectedPath,
  grouped = false,
  onSelect,
  onOpen,
  onContextMenu,
}: CommonFilesTileViewProps) => {
  // info 选中文件项
  const handleSelect = useCallback(
    (item: CommonFileItem) => {
      onSelect(item);
    },
    [onSelect],
  );

  // info 打开文件项
  const handleOpen = useCallback(
    (item: CommonFileItem) => {
      onOpen(item);
    },
    [onOpen],
  );

  return (
    <TileWrap $grouped={grouped} role="list">
      {items.map((item) => (
        <CommonFilesActionButton
          key={item.id}
          as={TileButton}
          item={item}
          title={item.name}
          role="listitem"
          selected={selectedPath === item.path}
          onSelect={handleSelect}
          onOpen={handleOpen}
          onContextMenu={onContextMenu}
        >
          <CommonFilesPreviewIcon item={item} iconSize={44} />
          <MetaWrap>
            <FileName>{item.name}</FileName>
            <FileMeta>
              {getCommonFileTypeText(item)} ·{' '}
              {item.kind === 'folder'
                ? '文件夹'
                : formatCommonFileSize(item.size)}
            </FileMeta>
          </MetaWrap>
        </CommonFilesActionButton>
      ))}
    </TileWrap>
  );
};

const TileWrap = styled.div<{ $grouped: boolean }>`
  width: 100%;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 14px;
  padding: 6px 4px ${({ $grouped }) => ($grouped ? '12px' : '36px')};
`;

const TileButton = styled.button`
  min-width: 0;
  min-height: 72px;
  display: flex;
  align-items: center;
  gap: 14px;
  border: 1px solid var(--theme-window-border);
  border-radius: 14px;
  padding: 12px;
  color: var(--theme-window-text-primary);
  background: var(--theme-window-surface-soft);
  cursor: pointer;
  text-align: left;

  transition:
    background 0.18s ease,
    transform 0.18s ease;

  &:hover,
  &[data-selected='true'] {
    background: rgba(92, 166, 255, 0.24);
  }

  &:hover {
    transform: translateY(-8px) scale(1.08);
  }

  &[data-selected='true'] {
    box-shadow: inset 0 0 0 1px var(--theme-window-highlight);
  }

  &:active {
    transform: scale(0.96);
  }

  @media (prefers-reduced-motion: reduce) {
    transition: none;

    &:hover,
    &:active {
      transform: none;
    }
  }
`;

const MetaWrap = styled.div`
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
`;

const FileName = styled.span`
  min-width: 0;
  overflow: hidden;
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const FileMeta = styled.span`
  min-width: 0;
  overflow: hidden;
  color: var(--theme-window-text-secondary);
  font-size: ${FontSize.Small};
  text-overflow: ellipsis;
  white-space: nowrap;
`;
