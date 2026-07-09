import type { CommonFilesRootType } from '../../../../../../apis/commonFiles';
import type { DesktopFileViewMode } from '../../providers';
import type { CommonFilesSortDirection, CommonFilesSortKey } from '../../providers';
import type { MacMenuItem } from '../../providers/ContextMenuProvider';
import { MacContextActionKeys } from './contextMenuKeys';

// info 常用目录菜单选项
export type CommonFilesRootMenuOption = {
  rootType: CommonFilesRootType;
  label: string;
};

// info 常用文件查看方式选项
export type CommonFilesViewModeOption = {
  label: string;
  value: DesktopFileViewMode;
};

// info 常用文件菜单宽度配置
export const CommonFilesMenuConfig = { width: 220, secwid: 170, maxHeight: 380 };

// info 常用文件查看方式选项
export const CommonFilesViewModeOptions: CommonFilesViewModeOption[] = [
  { label: '超大图标', value: 'extraLarge' },
  { label: '大图标', value: 'large' },
  { label: '中等图标', value: 'medium' },
  { label: '小图标', value: 'small' },
  { label: '列表', value: 'list' },
  { label: '详细信息', value: 'details' },
  { label: '平铺', value: 'tiles' },
  { label: '内容', value: 'content' },
];

// info 常用文件排序字段选项
export const CommonFilesSortKeyOptions: Array<{
  label: string;
  value: CommonFilesSortKey;
}> = [
  { label: '名称', value: 'name' },
  { label: '修改日期', value: 'modifiedAt' },
  { label: '类型', value: 'type' },
  { label: '大小', value: 'size' },
];

// info 常用文件排序方向选项
export const CommonFilesSortDirectionOptions: Array<{
  label: string;
  value: CommonFilesSortDirection;
}> = [
  { label: '递增', value: 'asc' },
  { label: '递减', value: 'desc' },
];

// info 常用目录切换菜单
export const createCommonFilesRootMenu = (params: {
  rootOptions: CommonFilesRootMenuOption[];
  selectedRootType: CommonFilesRootType;
}): MacMenuItem => {
  return {
    label: '常用目录',
    children: params.rootOptions.map((option) => ({
      label: option.label,
      action: MacContextActionKeys.CommonFilesRootChange,
      payload: option.rootType,
      checked: params.selectedRootType === option.rootType,
    })),
  };
};

// info 查看方式切换菜单
export const createCommonFilesViewModeMenu = (
  selectedViewMode: DesktopFileViewMode,
): MacMenuItem => {
  return {
    label: '查看方式',
    children: CommonFilesViewModeOptions.map((option) => ({
      label: option.label,
      action: MacContextActionKeys.CommonFilesViewModeChange,
      payload: option.value,
      checked: selectedViewMode === option.value,
    })),
  };
};

// info 排序方式切换菜单
export const createCommonFilesSortMenu = (params: {
  selectedSortKey: CommonFilesSortKey;
  selectedSortDirection: CommonFilesSortDirection;
}): MacMenuItem => {
  return {
    label: '排序方式',
    children: [
      ...CommonFilesSortKeyOptions.map((option) => ({
        label: option.label,
        action: MacContextActionKeys.CommonFilesSortKeyChange,
        payload: option.value,
        checked: params.selectedSortKey === option.value,
      })),
      { key: 'sort-divider', label: '', type: 'hr' },
      ...CommonFilesSortDirectionOptions.map((option) => ({
        label: option.label,
        action: MacContextActionKeys.CommonFilesSortDirectionChange,
        payload: option.value,
        checked: params.selectedSortDirection === option.value,
      })),
    ],
  };
};

// info 空白区域菜单项
export const createCommonFilesShellMenuItems = (params: {
  currentPath: string;
  rootMenu: MacMenuItem;
  viewModeMenu: MacMenuItem;
  sortMenu: MacMenuItem;
}): MacMenuItem[] => {
  return [
    params.rootMenu,
    params.viewModeMenu,
    params.sortMenu,
    { label: '', type: 'hr' },
    {
      label: '粘贴到当前目录',
      action: MacContextActionKeys.CommonFilesPasteClipboard,
      disabled: !params.currentPath,
    },
    {
      label: '在资源管理器中查看',
      action: MacContextActionKeys.CommonFilesExploreCurrent,
      disabled: !params.currentPath,
    },
  ];
};

// info 文件项右键菜单项
export const createCommonFilesItemMenuItems = (params: {
  currentPath: string;
  isFolder: boolean;
  rootMenu: MacMenuItem;
  viewModeMenu: MacMenuItem;
  sortMenu: MacMenuItem;
}): MacMenuItem[] => {
  return [
    {
      label: params.isFolder ? '进入' : '打开',
      action: params.isFolder
        ? MacContextActionKeys.CommonFilesEnter
        : MacContextActionKeys.CommonFilesOpen,
    },
    ...(!params.isFolder
      ? [
          {
            label: '外部打开',
            action: MacContextActionKeys.CommonFilesOpenSystem,
          },
        ]
      : []),
    {
      label: '在资源管理器中查看',
      action: MacContextActionKeys.CommonFilesExploreItem,
    },
    { label: '', type: 'hr' },
    {
      label: '粘贴到当前目录',
      action: MacContextActionKeys.CommonFilesPasteClipboard,
      disabled: !params.currentPath,
    },
    params.rootMenu,
    params.viewModeMenu,
    params.sortMenu,
    {
      label: '查看当前文件夹',
      action: MacContextActionKeys.CommonFilesExploreCurrent,
      disabled: !params.currentPath,
    },
    { label: '', type: 'hr' },
    { label: '删除', action: MacContextActionKeys.CommonFilesRemove },
  ];
};
