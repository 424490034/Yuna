import { memo, useCallback } from 'react';
import type { MouseEvent } from 'react';
import type { CommonFileItem } from '../../../../../../../../../apis/commonFiles';
import type { DesktopFileViewMode } from '../../../../../providers';
import {
  isCommonFilesIconViewMode,
} from '../utils/virtualLayout';
import type {
  CommonFilesVirtualRow,
  CommonFilesVirtualViewConfig,
} from '../utils/virtualLayout';
import {
  formatCommonFileModifiedAt,
  formatCommonFileSize,
  getCommonFileTypeText,
} from '../utils/fileMeta';
import { CommonFilesActionButton } from './CommonFilesActionButton';
import { CommonFilesItem } from './CommonFilesItem';
import { CommonFilesPreviewIcon } from './CommonFilesPreviewIcon';
import {
  ContentRow,
  DetailCell,
  DetailRowButton,
  DetailsHeaderRow,
  DetailsRow,
  FileName,
  HeaderCell,
  ListButton,
  ListRow,
  SectionCount,
  SectionHeader,
  SectionTitle,
  TileButton,
  TileRow,
} from './CommonFilesVirtualRowRenderer.styles';
import {
  ContentButton,
  ContentFileName,
  FileMeta,
  IconGridRow,
  MetaWrap,
  TileFileName,
} from './CommonFilesVirtualRowRenderer.extraStyles';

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

// info 常用文件虚拟行渲染器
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
  // info 渲染列表模式文件项
  const renderListItem = useCallback(
    (item: CommonFileItem) => (
      <CommonFilesActionButton
        key={item.id}
        as={ListButton}
        item={item}
        title={item.name}
        role="listitem"
        selected={selectedPath === item.path}
        onSelect={onSelect}
        onOpen={onOpen}
        onContextMenu={onContextMenu}
      >
        <CommonFilesPreviewIcon item={item} iconSize={22} />
        <FileName>{item.name}</FileName>
      </CommonFilesActionButton>
    ),
    [onContextMenu, onOpen, onSelect, selectedPath],
  );

  // info 渲染详情模式文件项
  const renderDetailsItem = useCallback(
    (item: CommonFileItem) => (
      <CommonFilesActionButton
        key={item.id}
        as={DetailRowButton}
        item={item}
        title={item.name}
        role="row"
        selected={selectedPath === item.path}
        onSelect={onSelect}
        onOpen={onOpen}
        onContextMenu={onContextMenu}
      >
        <DetailCell>{item.name}</DetailCell>
        <DetailCell>{formatCommonFileModifiedAt(item.modifiedAt)}</DetailCell>
        <DetailCell>{getCommonFileTypeText(item)}</DetailCell>
        <DetailCell>
          {item.kind === 'folder' ? '--' : formatCommonFileSize(item.size)}
        </DetailCell>
      </CommonFilesActionButton>
    ),
    [onContextMenu, onOpen, onSelect, selectedPath],
  );

  // info 渲染平铺模式文件项
  const renderTileItem = useCallback(
    (item: CommonFileItem) => (
      <CommonFilesActionButton
        key={item.id}
        as={TileButton}
        item={item}
        title={item.name}
        role="listitem"
        selected={selectedPath === item.path}
        onSelect={onSelect}
        onOpen={onOpen}
        onContextMenu={onContextMenu}
      >
        <CommonFilesPreviewIcon item={item} iconSize={44} />
        <MetaWrap>
          <TileFileName>{item.name}</TileFileName>
          <FileMeta>
            {getCommonFileTypeText(item)} ·{' '}
            {item.kind === 'folder' ? '文件夹' : formatCommonFileSize(item.size)}
          </FileMeta>
        </MetaWrap>
      </CommonFilesActionButton>
    ),
    [onContextMenu, onOpen, onSelect, selectedPath],
  );

  // info 渲染内容模式文件项
  const renderContentItem = useCallback(
    (item: CommonFileItem) => (
      <CommonFilesActionButton
        key={item.id}
        as={ContentButton}
        item={item}
        title={item.name}
        role="listitem"
        selected={selectedPath === item.path}
        onSelect={onSelect}
        onOpen={onOpen}
        onContextMenu={onContextMenu}
      >
        <CommonFilesPreviewIcon item={item} iconSize={52} />
        <MetaWrap>
          <ContentFileName>{item.name}</ContentFileName>
          <FileMeta>{item.path}</FileMeta>
          <FileMeta>
            {getCommonFileTypeText(item)} · {formatCommonFileModifiedAt(item.modifiedAt)} ·{' '}
            {item.kind === 'folder' ? '文件夹' : formatCommonFileSize(item.size)}
          </FileMeta>
        </MetaWrap>
      </CommonFilesActionButton>
    ),
    [onContextMenu, onOpen, onSelect, selectedPath],
  );

  if (row.kind === 'sectionHeader') {
    return (
      <SectionHeader>
        <SectionTitle>{row.sectionLabel}</SectionTitle>
        <SectionCount>{row.sectionCount}</SectionCount>
      </SectionHeader>
    );
  }

  if (row.kind === 'detailsHeader') {
    return (
      <DetailsHeaderRow role="row">
        <HeaderCell>名称</HeaderCell>
        <HeaderCell>修改日期</HeaderCell>
        <HeaderCell>类型</HeaderCell>
        <HeaderCell>大小</HeaderCell>
      </DetailsHeaderRow>
    );
  }

  if (viewMode === 'details') {
    return <DetailsRow role="table">{row.items.map(renderDetailsItem)}</DetailsRow>;
  }

  if (viewMode === 'content') {
    return <ContentRow role="list">{row.items.map(renderContentItem)}</ContentRow>;
  }

  if (viewMode === 'tiles') {
    return (
      <TileRow role="list" $columns={columns} $config={config}>
        {row.items.map(renderTileItem)}
      </TileRow>
    );
  }

  if (viewMode === 'list') {
    return (
      <ListRow role="list" $columns={columns} $config={config}>
        {row.items.map(renderListItem)}
      </ListRow>
    );
  }

  if (!isCommonFilesIconViewMode(viewMode)) return null;

  return (
    <IconGridRow role="list" $columns={columns} $config={config}>
      {row.items.map((item, index) => (
        <CommonFilesItem
          key={item.id}
          item={item}
          index={row.itemStartIndex + index}
          viewMode={viewMode}
          selected={selectedPath === item.path}
          onSelect={onSelect}
          onOpen={onOpen}
          onContextMenu={onContextMenu}
        />
      ))}
    </IconGridRow>
  );
});
