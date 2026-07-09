import { MouseEvent, useCallback } from 'react';
import styled from 'styled-components';
import { CommonFileItem } from '../../../../../../../../../apis/commonFiles';
import { FontSize } from '../../../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../../../styles/FontWeight';
import {
  formatCommonFileModifiedAt,
  formatCommonFileSize,
  getCommonFileTypeText,
} from '../utils/fileMeta';
import { CommonFilesActionButton } from './CommonFilesActionButton';
import { CommonFilesPreviewIcon } from './CommonFilesPreviewIcon';

// info 常用文件内容视图参数
export type CommonFilesContentViewProps = {
  items: CommonFileItem[];
  selectedPath: string;
  grouped?: boolean;
  onSelect: (item: CommonFileItem) => void;
  onOpen: (item: CommonFileItem) => void;
  onContextMenu: (event: MouseEvent<HTMLButtonElement>, item: CommonFileItem) => void;
};

// info 常用文件内容视图
export const CommonFilesContentView = ({
  items,
  selectedPath,
  grouped = false,
  onSelect,
  onOpen,
  onContextMenu,
}: CommonFilesContentViewProps) => {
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
    <ContentWrap $grouped={grouped} role="list">
      {items.map((item) => (
        <CommonFilesActionButton
          key={item.id}
          as={ContentButton}
          item={item}
          title={item.name}
          role="listitem"
          selected={selectedPath === item.path}
          onSelect={handleSelect}
          onOpen={handleOpen}
          onContextMenu={onContextMenu}
        >
          <CommonFilesPreviewIcon item={item} iconSize={52} />
          <MetaWrap>
            <FileName>{item.name}</FileName>
            <FileMeta>{item.path}</FileMeta>
            <FileMeta>
              {getCommonFileTypeText(item)} · {formatCommonFileModifiedAt(item.modifiedAt)} ·{' '}
              {item.kind === 'folder' ? '文件夹' : formatCommonFileSize(item.size)}
            </FileMeta>
          </MetaWrap>
        </CommonFilesActionButton>
      ))}
    </ContentWrap>
  );
};

const ContentWrap = styled.div<{ $grouped: boolean }>`
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 6px 4px ${({ $grouped }) => ($grouped ? '12px' : '36px')};
`;

const ContentButton = styled.button`
  min-width: 0;
  min-height: 86px;
  display: flex;
  align-items: center;
  gap: 16px;
  border: 1px solid var(--theme-window-border);
  border-radius: 16px;
  padding: 14px 16px;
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

const MetaWrap = styled.div`
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

const FileName = styled.span`
  min-width: 0;
  overflow: hidden;
  font-size: ${FontSize.Large};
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
