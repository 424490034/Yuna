import { memo } from 'react';
import type { MouseEvent } from 'react';
import styled from 'styled-components';
import type { CommonFileItem } from '../../../../apis/commonFiles';
import type {
  DesktopAppViewMode,
  DesktopFileViewMode,
} from '../types';
import type { CommonFilesVirtualRow } from '../utils/virtualLayout';
import type { CommonFilesVirtualViewConfig } from '../utils/virtualLayoutConfig';
import {
  formatCommonFileModifiedAt,
  formatCommonFileSize,
  getCommonFileTypeText,
} from '../utils/fileMeta';
import { isCommonFilesIconViewMode } from '../utils/virtualLayout';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';
import { Color } from '../../../../../../styles/Color';
import { CommonFilesItem } from './CommonFilesItem';
import { CommonFilesPreviewIcon } from './CommonFilesPreviewIcon';

// info 常用文件虚拟行渲染参数
export type CommonFilesVirtualRowRendererProps = {
  row: CommonFilesVirtualRow;
  selectedPath: string;
  viewMode: DesktopFileViewMode;
  columns: number;
  config: CommonFilesVirtualViewConfig;
  onSelect: (item: CommonFileItem) => void;
  onOpen: (item: CommonFileItem) => void;
  onContextMenu: (
    event: MouseEvent<HTMLButtonElement>,
    item: CommonFileItem,
  ) => void;
};

// info 常用文件虚拟行渲染器（简化版，支持分组标题/详情表头/多种行模式）
export const CommonFilesVirtualRowRenderer = memo(function CommonFilesVirtualRowRenderer({
  row,
  selectedPath,
  viewMode,
  columns,
  config,
  onSelect,
  onOpen,
  onContextMenu,
}: CommonFilesVirtualRowRendererProps) {
  // info 渲染分组标题行
  if (row.kind === 'sectionHeader') {
    return (
      <SectionHeader>
        <SectionLabel>{row.sectionLabel}</SectionLabel>
        <SectionCount>{row.sectionCount} 项</SectionCount>
      </SectionHeader>
    );
  }

  // info 渲染详情模式表头行
  if (row.kind === 'detailsHeader') {
    return (
      <DetailsHeader>
        <DetailsCol>名称</DetailsCol>
        <DetailsCol>修改日期</DetailsCol>
        <DetailsCol>类型</DetailsCol>
        <DetailsCol>大小</DetailsCol>
      </DetailsHeader>
    );
  }

  // info 图标模式行渲染
  if (isCommonFilesIconViewMode(viewMode)) {
    return (
      <ItemsRow $columns={columns} $gap={config.columnGap}>
        {row.items.map((item, index) => (
          <CommonFilesItem
            key={item.id}
            item={item}
            index={row.itemStartIndex + index}
            viewMode={viewMode as DesktopAppViewMode}
            selected={selectedPath === item.path}
            onSelect={onSelect}
            onOpen={onOpen}
            onContextMenu={onContextMenu}
          />
        ))}
      </ItemsRow>
    );
  }

  // info 详情模式行渲染
  if (viewMode === 'details') {
    return (
      <ListRowsWrap>
        {row.items.map((item) => (
          <DetailButton
            key={item.id}
            type="button"
            $selected={selectedPath === item.path}
            onClick={() => onSelect(item)}
            onDoubleClick={() => onOpen(item)}
          >
            <DetailCell>{item.name}</DetailCell>
            <DetailCell>{formatCommonFileModifiedAt(item.modifiedAt)}</DetailCell>
            <DetailCell>{getCommonFileTypeText(item)}</DetailCell>
            <DetailCell>
              {item.kind === 'folder' ? '--' : formatCommonFileSize(item.size)}
            </DetailCell>
          </DetailButton>
        ))}
      </ListRowsWrap>
    );
  }

  // info 列表/平铺/内容模式行渲染
  return (
    <ListRowsWrap>
      {row.items.map((item) => (
        <ListItemButton
          key={item.id}
          type="button"
          $selected={selectedPath === item.path}
          onClick={() => onSelect(item)}
          onDoubleClick={() => onOpen(item)}
        >
          <CommonFilesPreviewIcon item={item} iconSize={32} />
          <ListItemName>{item.name}</ListItemName>
          <ListItemMeta>
            {getCommonFileTypeText(item)} ·{' '}
            {item.kind === 'folder' ? '--' : formatCommonFileSize(item.size)}
          </ListItemMeta>
        </ListItemButton>
      ))}
    </ListRowsWrap>
  );
});

// info 分组标题容器
const SectionHeader = styled.div`
  min-height: 28px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 8px;
  border-bottom: 1px solid var(--theme-window-border, rgba(0, 0, 0, 0.08));
`;

// info 分组标题文字
const SectionLabel = styled.span`
  color: var(--theme-window-text-primary, rgba(0, 0, 0, 0.88));
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
`;

// info 分组数量文字
const SectionCount = styled.span`
  color: var(--theme-window-text-secondary, rgba(0, 0, 0, 0.45));
  font-size: ${FontSize.Small};
`;

// info 详情表头
const DetailsHeader = styled.div`
  display: grid;
  grid-template-columns: minmax(220px, 1.6fr) minmax(150px, 0.9fr) minmax(
      120px,
      0.7fr
    ) minmax(88px, 0.5fr);
  gap: 10px;
  padding: 0 16px 8px;
  color: var(--theme-window-text-secondary, rgba(0, 0, 0, 0.45));
  font-size: ${FontSize.Small};
`;

// info 详情表头单元格
const DetailsCol = styled.div`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 图标模式行容器
const ItemsRow = styled.div<{ $columns: number; $gap: number }>`
  width: 100%;
  display: grid;
  grid-template-columns: repeat(${({ $columns }) => $columns}, minmax(0, 1fr));
  gap: 0 ${({ $gap }) => `${$gap}px`};
  padding: 0 4px;
`;

// info 列表模式行包裹
const ListRowsWrap = styled.div`
  width: 100%;
  padding: 0 4px;
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

// info 列表模式按钮
const ListItemButton = styled.button<{ $selected: boolean }>`
  min-width: 0;
  min-height: 44px;
  display: flex;
  align-items: center;
  gap: 12px;
  border: 1px solid transparent;
  border-radius: 10px;
  padding: 6px 12px;
  color: var(--theme-window-text-primary, rgba(0, 0, 0, 0.88));
  background: transparent;
  cursor: pointer;
  text-align: left;

  &:hover,
  &[data-selected='true'] {
    background: rgba(92, 166, 255, 0.14);
  }

  ${({ $selected }) =>
    $selected ? 'background: rgba(92, 166, 255, 0.24); box-shadow: inset 0 0 0 1px rgba(92, 166, 255, 0.6);' : ''}
`;

// info 列表模式文件名
const ListItemName = styled.span`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: ${FontSize.Small};
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 列表模式元信息
const ListItemMeta = styled.span`
  min-width: 0;
  overflow: hidden;
  color: var(--theme-window-text-secondary, rgba(0, 0, 0, 0.45));
  font-size: ${FontSize.Small};
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 详情模式按钮
const DetailButton = styled.button<{ $selected: boolean }>`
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
  color: var(--theme-window-text-primary, rgba(0, 0, 0, 0.88));
  background: transparent;
  cursor: pointer;
  text-align: left;

  &:hover,
  &[data-selected='true'] {
    background: ${Color.SelectionHoverBackground};
  }

  ${({ $selected }) =>
    $selected ? `background: ${Color.SelectionBackground}; box-shadow: inset 0 0 0 1px ${Color.SelectionStrong};` : ''}
`;

// info 详情模式单元格
const DetailCell = styled.span`
  min-width: 0;
  overflow: hidden;
  font-size: ${FontSize.Small};
  text-overflow: ellipsis;
  white-space: nowrap;
`;
