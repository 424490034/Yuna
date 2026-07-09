import type {
  CommonFileItem,
  CommonFilesRootType,
} from '../../../apis/commonFiles';

// info 常用目录入口配置
export type CommonFilesRootOption = {
  rootType: CommonFilesRootType;
  label: string;
  icon: string;
};

// info 面包屑项配置
export type CommonFilesBreadcrumbItem = {
  name: string;
  path: string;
  isRoot: boolean;
};

// info 桌面应用图标视图模式
export type DesktopAppViewMode = 'extraLarge' | 'large' | 'medium' | 'small';

// info 桌面文件视图模式
export type DesktopFileViewMode =
  | DesktopAppViewMode
  | 'list'
  | 'details'
  | 'tiles'
  | 'content';

// info 常用文件排序字段
export type CommonFilesSortKey = 'name' | 'modifiedAt' | 'type' | 'size';

// info 常用文件排序方向
export type CommonFilesSortDirection = 'asc' | 'desc';

// info 常用文件排序状态
export type CommonFilesSortState = {
  key: CommonFilesSortKey;
  direction: CommonFilesSortDirection;
};

// info 预览文件项类型（兼容图片预览）
export type CommonFilesPreviewItem = CommonFileItem | null;
