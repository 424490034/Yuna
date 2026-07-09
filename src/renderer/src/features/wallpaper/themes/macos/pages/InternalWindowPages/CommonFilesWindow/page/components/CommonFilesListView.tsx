import { MouseEvent, useCallback } from 'react';
import styled from 'styled-components';
import { CommonFileItem } from '../../../../../../../../../apis/commonFiles';
import { FontSize } from '../../../../../../../../../styles/FontSize';
import { CommonFilesActionButton } from './CommonFilesActionButton';
import { CommonFilesPreviewIcon } from './CommonFilesPreviewIcon';

// info 常用文件列表视图参数
export type CommonFilesListViewProps = {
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

// info 常用文件列表视图
export const CommonFilesListView = ({
  items,
  selectedPath,
  grouped = false,
  onSelect,
  onOpen,
  onContextMenu,
}: CommonFilesListViewProps) => {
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
    <ListWrap $grouped={grouped} role="list">
      {items.map((item) => (
        <CommonFilesActionButton
          key={item.id}
          as={ListButton}
          item={item}
          title={item.name}
          role="listitem"
          selected={selectedPath === item.path}
          onSelect={handleSelect}
          onOpen={handleOpen}
          onContextMenu={onContextMenu}
        >
          <CommonFilesPreviewIcon item={item} iconSize={22} />
          <FileName>{item.name}</FileName>
        </CommonFilesActionButton>
      ))}
    </ListWrap>
  );
};

const ListWrap = styled.div<{ $grouped: boolean }>`
  width: 100%;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 6px 14px;
  padding: 6px 4px ${({ $grouped }) => ($grouped ? '12px' : '36px')};
`;

const ListButton = styled.button`
  min-width: 0;
  height: 32px;
  display: flex;
  align-items: center;
  gap: 8px;
  border: 0;
  border-radius: 8px;
  padding: 0 8px;
  color: var(--theme-window-text-primary);
  background: var(--theme-window-surface-soft);
  cursor: pointer;
  text-align: left;

  &:hover,
  &[data-selected='true'] {
    background: rgba(92, 166, 255, 0.24);
  }

  &[data-selected='true'] {
    box-shadow: inset 0 0 0 1px var(--theme-window-highlight);
  }
`;

const FileName = styled.span`
  min-width: 0;
  overflow: hidden;
  font-size: ${FontSize.Small};
  text-overflow: ellipsis;
  white-space: nowrap;
`;
