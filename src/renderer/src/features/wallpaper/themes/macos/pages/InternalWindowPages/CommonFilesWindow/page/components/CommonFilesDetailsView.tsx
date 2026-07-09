import { MouseEvent, useCallback } from 'react';
import styled from 'styled-components';
import { CommonFileItem } from '../../../../../../../../../apis/commonFiles';
import { FontSize } from '../../../../../../../../../styles/FontSize';
import {
  formatCommonFileModifiedAt,
  formatCommonFileSize,
  getCommonFileTypeText,
} from '../utils/fileMeta';
import { CommonFilesActionButton } from './CommonFilesActionButton';

// info 常用文件详细信息视图参数
export type CommonFilesDetailsViewProps = {
  items: CommonFileItem[];
  selectedPath: string;
  grouped?: boolean;
  showHeader?: boolean;
  onSelect: (item: CommonFileItem) => void;
  onOpen: (item: CommonFileItem) => void;
  onContextMenu: (
    event: MouseEvent<HTMLButtonElement>,
    item: CommonFileItem,
  ) => void;
};

// info 常用文件详细信息视图
export const CommonFilesDetailsView = ({
  items,
  selectedPath,
  grouped = false,
  showHeader = true,
  onSelect,
  onOpen,
  onContextMenu,
}: CommonFilesDetailsViewProps) => {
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
    <DetailsWrap $grouped={grouped} role="table">
      {showHeader ? (
        <HeaderRow role="row">
          <HeaderCell>名称</HeaderCell>
          <HeaderCell>修改日期</HeaderCell>
          <HeaderCell>类型</HeaderCell>
          <HeaderCell>大小</HeaderCell>
        </HeaderRow>
      ) : null}
      {items.map((item) => (
        <CommonFilesActionButton
          key={item.id}
          as={DetailRow}
          item={item}
          title={item.name}
          role="row"
          selected={selectedPath === item.path}
          onSelect={handleSelect}
          onOpen={handleOpen}
          onContextMenu={onContextMenu}
        >
          <Cell>{item.name}</Cell>
          <Cell>{formatCommonFileModifiedAt(item.modifiedAt)}</Cell>
          <Cell>{getCommonFileTypeText(item)}</Cell>
          <Cell>
            {item.kind === 'folder' ? '--' : formatCommonFileSize(item.size)}
          </Cell>
        </CommonFilesActionButton>
      ))}
    </DetailsWrap>
  );
};

const DetailsWrap = styled.div<{ $grouped: boolean }>`
  width: 100%;
  padding: 4px 4px ${({ $grouped }) => ($grouped ? '12px' : '36px')};
`;

const HeaderRow = styled.div`
  display: grid;
  grid-template-columns: minmax(220px, 1.6fr) minmax(150px, 0.9fr) minmax(
      120px,
      0.7fr
    ) minmax(88px, 0.5fr);
  gap: 10px;
  padding: 0 12px 8px;
  color: var(--theme-window-text-secondary);
  font-size: ${FontSize.Small};
`;

const HeaderCell = styled.div`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const DetailRow = styled.button`
  width: 100%;
  min-width: 0;
  height: 36px;
  display: grid;
  grid-template-columns: minmax(220px, 1.6fr) minmax(150px, 0.9fr) minmax(
      120px,
      0.7fr
    ) minmax(88px, 0.5fr);
  gap: 10px;
  align-items: center;
  border: 0;
  border-radius: 8px;
  padding: 0 12px;
  color: var(--theme-window-text-primary);
  background: transparent;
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

const Cell = styled.span`
  min-width: 0;
  overflow: hidden;
  font-size: ${FontSize.Small};
  text-overflow: ellipsis;
  white-space: nowrap;
`;
