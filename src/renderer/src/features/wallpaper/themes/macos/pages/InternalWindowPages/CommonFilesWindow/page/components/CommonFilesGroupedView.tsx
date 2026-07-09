import { useMemo } from 'react';
import type { MouseEvent } from 'react';
import type { CommonFileItem } from '../../../../../../../../../apis/commonFiles';
import type { DesktopFileViewMode } from '../../../../../providers';
import { buildCommonFilesDateSections } from '../utils/dateGroup';
import {
  getCommonFilesVirtualBaseLayout,
  getVisibleCommonFilesVirtualRows,
} from '../utils/virtualLayout';
import type { CommonFilesVirtualViewport } from './CommonFilesGrid';
import { CommonFilesVirtualRowRenderer } from './CommonFilesVirtualRowRenderer';
import {
  VirtualRow,
  VirtualWrap,
} from './CommonFilesVirtualRowRenderer.styles';

// info 常用文件分组视图参数
export type CommonFilesGroupedViewProps = {
  items: CommonFileItem[];
  selectedPath: string;
  viewMode: DesktopFileViewMode;
  viewport: CommonFilesVirtualViewport;
  onSelect: (item: CommonFileItem) => void;
  onOpen: (item: CommonFileItem) => void;
  onContextMenu: (
    event: MouseEvent<HTMLButtonElement>,
    item: CommonFileItem,
  ) => void;
};

// info 常用文件分组视图
export const CommonFilesGroupedView = ({
  items,
  selectedPath,
  viewMode,
  viewport,
  onSelect,
  onOpen,
  onContextMenu,
}: CommonFilesGroupedViewProps) => {
  // info 当前日期分组列表
  const sections = useMemo(() => {
    return buildCommonFilesDateSections(items);
  }, [items]);

  // info 当前虚拟基础布局结果
  const virtualLayout = useMemo(() => {
    return getCommonFilesVirtualBaseLayout({
      sections,
      viewMode,
      viewportWidth: viewport.width,
    });
  }, [sections, viewMode, viewport.width]);

  // info 当前可见虚拟行
  const visibleRows = useMemo(() => {
    return getVisibleCommonFilesVirtualRows(
      virtualLayout.rows,
      viewport.scrollTop,
      viewport.height,
    );
  }, [virtualLayout.rows, viewport.height, viewport.scrollTop]);

  return (
    <VirtualWrap $height={virtualLayout.totalHeight}>
      {visibleRows.map((row) => (
        <VirtualRow key={row.id} $top={row.top} $height={row.height}>
          <CommonFilesVirtualRowRenderer
            row={row}
            selectedPath={selectedPath}
            viewMode={viewMode}
            columns={virtualLayout.columns}
            config={virtualLayout.config}
            onSelect={onSelect}
            onOpen={onOpen}
            onContextMenu={onContextMenu}
          />
        </VirtualRow>
      ))}
    </VirtualWrap>
  );
};
