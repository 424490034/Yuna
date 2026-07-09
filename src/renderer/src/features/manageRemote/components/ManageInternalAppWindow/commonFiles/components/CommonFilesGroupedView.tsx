import { memo, useMemo } from 'react';
import type { MouseEvent } from 'react';
import styled from 'styled-components';
import type { CommonFileItem } from '../../../../apis/commonFiles';
import type { DesktopFileViewMode } from '../types';
import { buildCommonFilesDateSections } from '../utils/dateGroup';
import {
  getCommonFilesVirtualBaseLayout,
  getVisibleCommonFilesVirtualRows,
} from '../utils/virtualLayout';
import { CommonFilesVirtualRowRenderer } from './CommonFilesVirtualRowRenderer';

// info 常用文件虚拟视口信息
export type CommonFilesVirtualViewport = {
  width: number;
  height: number;
  scrollTop: number;
};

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

// info 常用文件分组视图（虚拟滚动调度）
export const CommonFilesGroupedView = memo(function CommonFilesGroupedView({
  items,
  selectedPath,
  viewMode,
  viewport,
  onSelect,
  onOpen,
  onContextMenu,
}: CommonFilesGroupedViewProps) {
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
});

// info 虚拟列表总高度容器
const VirtualWrap = styled.div<{ $height: number }>`
  position: relative;
  width: 100%;
  height: ${({ $height }) => `${$height}px`};
  min-height: 1px;
`;

// info 虚拟列表可见行容器
const VirtualRow = styled.div<{ $top: number; $height: number }>`
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: ${({ $height }) => `${$height}px`};
  transform: translateY(${({ $top }) => `${$top}px`});
  will-change: transform;
`;
