import type { CommonFileItem } from '../../../../../../../../../apis/commonFiles';
import type { DesktopAppViewMode, DesktopFileViewMode } from '../../../../../providers';
import type { CommonFilesDateGroupSection } from './dateGroup';
import {
  CommonFilesVirtualConfigMap,
  CommonFilesVirtualViewConfig,
} from './virtualLayoutConfig';

export type { CommonFilesVirtualViewConfig } from './virtualLayoutConfig';

// info 常用文件虚拟布局行类型
export type CommonFilesVirtualRowKind = 'sectionHeader' | 'detailsHeader' | 'items';

// info 常用文件虚拟布局行
export type CommonFilesVirtualRow = {
  id: string;
  kind: CommonFilesVirtualRowKind;
  top: number;
  height: number;
  sectionKey: string;
  sectionLabel: string;
  sectionCount: number;
  items: CommonFileItem[];
  itemStartIndex: number;
};

// info 常用文件虚拟基础布局结果
export type CommonFilesVirtualBaseLayout = {
  rows: CommonFilesVirtualRow[];
  totalHeight: number;
  columns: number;
  config: CommonFilesVirtualViewConfig;
};

// info 常用文件虚拟布局结果
export type CommonFilesVirtualLayout = CommonFilesVirtualBaseLayout & {
  visibleRows: CommonFilesVirtualRow[];
};

// info 常用文件虚拟布局参数
export type CommonFilesVirtualLayoutParams = {
  sections: CommonFilesDateGroupSection[];
  viewMode: DesktopFileViewMode;
  viewportWidth: number;
  viewportHeight: number;
  scrollTop: number;
};

// info 常用文件虚拟列表预渲染高度
const VirtualOverscan = 420;

// info 常用文件默认视口宽度
const DefaultViewportWidth = 960;

// info 判断是否为图标视图模式
export const isCommonFilesIconViewMode = (
  viewMode: DesktopFileViewMode,
): viewMode is DesktopAppViewMode => {
  return ['extraLarge', 'large', 'medium', 'small'].includes(viewMode);
};

// info 获取常用文件视图布局配置
export const getCommonFilesVirtualViewConfig = (
  viewMode: DesktopFileViewMode,
): CommonFilesVirtualViewConfig => {
  return CommonFilesVirtualConfigMap[viewMode];
};

// info 计算常用文件虚拟列数
export const getCommonFilesVirtualColumns = (
  viewMode: DesktopFileViewMode,
  viewportWidth: number,
): number => {
  if (viewMode === 'details' || viewMode === 'content') return 1;

  const config = getCommonFilesVirtualViewConfig(viewMode);
  const safeWidth = Math.max(viewportWidth || DefaultViewportWidth, config.minWidth);
  const availableWidth = Math.max(1, safeWidth - 8);

  return Math.max(
    1,
    Math.floor((availableWidth + config.columnGap) / (config.minWidth + config.columnGap)),
  );
};

// info 创建常用文件虚拟行
const createVirtualRow = (params: {
  id: string;
  kind: CommonFilesVirtualRowKind;
  top: number;
  height: number;
  sectionKey: string;
  sectionLabel: string;
  sectionCount: number;
  items?: CommonFileItem[];
  itemStartIndex?: number;
}): CommonFilesVirtualRow => {
  return {
    id: params.id,
    kind: params.kind,
    top: params.top,
    height: params.height,
    sectionKey: params.sectionKey,
    sectionLabel: params.sectionLabel,
    sectionCount: params.sectionCount,
    items: params.items ?? [],
    itemStartIndex: params.itemStartIndex ?? 0,
  };
};

// info 构建常用文件虚拟行列表
const buildCommonFilesVirtualRows = (
  sections: CommonFilesDateGroupSection[],
  viewMode: DesktopFileViewMode,
  columns: number,
  config: CommonFilesVirtualViewConfig,
): { rows: CommonFilesVirtualRow[]; totalHeight: number } => {
  const rows: CommonFilesVirtualRow[] = [];
  let top = 0;

  sections.forEach((section, sectionIndex) => {
    if (sectionIndex > 0) top += config.sectionGap;

    const stableSectionKey = `${section.key}-${sectionIndex}`;

    rows.push(createVirtualRow({
      id: `${stableSectionKey}-header`,
      kind: 'sectionHeader',
      top,
      height: config.sectionHeaderHeight,
      sectionKey: stableSectionKey,
      sectionLabel: section.label,
      sectionCount: section.items.length,
    }));
    top += config.sectionHeaderHeight + config.topPadding;

    if (viewMode === 'details') {
      rows.push(createVirtualRow({
        id: `${stableSectionKey}-details-header`,
        kind: 'detailsHeader',
        top,
        height: config.detailsHeaderHeight,
        sectionKey: stableSectionKey,
        sectionLabel: section.label,
        sectionCount: section.items.length,
      }));
      top += config.detailsHeaderHeight;
    }

    for (let itemIndex = 0; itemIndex < section.items.length; itemIndex += columns) {
      const rowItems = section.items.slice(itemIndex, itemIndex + columns);
      const rowIndex = Math.floor(itemIndex / columns);

      rows.push(createVirtualRow({
        id: `${stableSectionKey}-items-${rowIndex}`,
        kind: 'items',
        top,
        height: config.rowHeight,
        sectionKey: stableSectionKey,
        sectionLabel: section.label,
        sectionCount: section.items.length,
        items: rowItems,
        itemStartIndex: itemIndex,
      }));
      top += config.rowHeight;

      if (itemIndex + columns < section.items.length) top += config.rowGap;
    }

    top += config.bottomPadding;
  });

  return {
    rows,
    totalHeight: top,
  };
};

// info 查找常用文件可见起始行
const getVisibleStartIndex = (rows: CommonFilesVirtualRow[], start: number): number => {
  let left = 0;
  let right = rows.length - 1;
  let result = rows.length;

  while (left <= right) {
    const middle = Math.floor((left + right) / 2);
    const row = rows[middle];

    if (row.top + row.height >= start) {
      result = middle;
      right = middle - 1;
    } else {
      left = middle + 1;
    }
  }

  return result;
};

// info 获取常用文件可见虚拟行
export const getVisibleCommonFilesVirtualRows = (
  rows: CommonFilesVirtualRow[],
  scrollTop: number,
  viewportHeight: number,
): CommonFilesVirtualRow[] => {
  const start = Math.max(0, scrollTop - VirtualOverscan);
  const end = scrollTop + viewportHeight + VirtualOverscan;
  const startIndex = getVisibleStartIndex(rows, start);
  const visibleRows: CommonFilesVirtualRow[] = [];

  for (let index = startIndex; index < rows.length; index += 1) {
    const row = rows[index];

    if (row.top > end) break;

    visibleRows.push(row);
  }

  return visibleRows;
};

// info 获取常用文件虚拟基础布局
export const getCommonFilesVirtualBaseLayout = ({
  sections,
  viewMode,
  viewportWidth,
}: Omit<CommonFilesVirtualLayoutParams, 'viewportHeight' | 'scrollTop'>): CommonFilesVirtualBaseLayout => {
  const config = getCommonFilesVirtualViewConfig(viewMode);
  const columns = getCommonFilesVirtualColumns(viewMode, viewportWidth);
  const { rows, totalHeight } = buildCommonFilesVirtualRows(
    sections,
    viewMode,
    columns,
    config,
  );

  return {
    rows,
    totalHeight,
    columns,
    config,
  };
};

// info 获取常用文件虚拟布局
export const getCommonFilesVirtualLayout = ({
  sections,
  viewMode,
  viewportWidth,
  viewportHeight,
  scrollTop,
}: CommonFilesVirtualLayoutParams): CommonFilesVirtualLayout => {
  const baseLayout = getCommonFilesVirtualBaseLayout({
    sections,
    viewMode,
    viewportWidth,
  });
  const visibleRows = getVisibleCommonFilesVirtualRows(
    baseLayout.rows,
    scrollTop,
    Math.max(viewportHeight, 1),
  );

  return {
    ...baseLayout,
    visibleRows,
  };
};
