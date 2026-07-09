import type { DesktopFileViewMode } from '../../../../../providers';

// info 常用文件视图布局配置
export type CommonFilesVirtualViewConfig = {
  minWidth: number;
  itemWidth: number;
  rowHeight: number;
  rowGap: number;
  columnGap: number;
  topPadding: number;
  bottomPadding: number;
  sectionHeaderHeight: number;
  sectionGap: number;
  detailsHeaderHeight: number;
};

// info 常用文件标题行高度
const SectionHeaderHeight = 28;

// info 常用文件分组间距
const SectionGap = 18;

// info 常用文件详情表头高度
const DetailsHeaderHeight = 26;

// info 常用文件视图布局配置映射
export const CommonFilesVirtualConfigMap: Record<
  DesktopFileViewMode,
  CommonFilesVirtualViewConfig
> = {
  extraLarge: {
    minWidth: 164,
    itemWidth: 164,
    rowHeight: 164,
    rowGap: 30,
    columnGap: 24,
    topPadding: 8,
    bottomPadding: 12,
    sectionHeaderHeight: SectionHeaderHeight,
    sectionGap: SectionGap,
    detailsHeaderHeight: DetailsHeaderHeight,
  },
  large: {
    minWidth: 138,
    itemWidth: 138,
    rowHeight: 140,
    rowGap: 26,
    columnGap: 20,
    topPadding: 8,
    bottomPadding: 12,
    sectionHeaderHeight: SectionHeaderHeight,
    sectionGap: SectionGap,
    detailsHeaderHeight: DetailsHeaderHeight,
  },
  medium: {
    minWidth: 124,
    itemWidth: 124,
    rowHeight: 122,
    rowGap: 24,
    columnGap: 18,
    topPadding: 8,
    bottomPadding: 12,
    sectionHeaderHeight: SectionHeaderHeight,
    sectionGap: SectionGap,
    detailsHeaderHeight: DetailsHeaderHeight,
  },
  small: {
    minWidth: 88,
    itemWidth: 88,
    rowHeight: 92,
    rowGap: 18,
    columnGap: 12,
    topPadding: 8,
    bottomPadding: 12,
    sectionHeaderHeight: SectionHeaderHeight,
    sectionGap: SectionGap,
    detailsHeaderHeight: DetailsHeaderHeight,
  },
  list: {
    minWidth: 220,
    itemWidth: 220,
    rowHeight: 32,
    rowGap: 6,
    columnGap: 14,
    topPadding: 6,
    bottomPadding: 12,
    sectionHeaderHeight: SectionHeaderHeight,
    sectionGap: SectionGap,
    detailsHeaderHeight: DetailsHeaderHeight,
  },
  details: {
    minWidth: 0,
    itemWidth: 0,
    rowHeight: 36,
    rowGap: 0,
    columnGap: 0,
    topPadding: 4,
    bottomPadding: 12,
    sectionHeaderHeight: SectionHeaderHeight,
    sectionGap: SectionGap,
    detailsHeaderHeight: DetailsHeaderHeight,
  },
  tiles: {
    minWidth: 260,
    itemWidth: 260,
    rowHeight: 72,
    rowGap: 14,
    columnGap: 14,
    topPadding: 6,
    bottomPadding: 12,
    sectionHeaderHeight: SectionHeaderHeight,
    sectionGap: SectionGap,
    detailsHeaderHeight: DetailsHeaderHeight,
  },
  content: {
    minWidth: 0,
    itemWidth: 0,
    rowHeight: 86,
    rowGap: 12,
    columnGap: 0,
    topPadding: 6,
    bottomPadding: 12,
    sectionHeaderHeight: SectionHeaderHeight,
    sectionGap: SectionGap,
    detailsHeaderHeight: DetailsHeaderHeight,
  },
};
