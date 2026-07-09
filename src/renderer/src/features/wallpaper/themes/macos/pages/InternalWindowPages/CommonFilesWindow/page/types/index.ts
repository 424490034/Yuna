import { CommonFilesRootType } from '../../../../../../../../../apis/commonFiles';
import { DesktopFileViewMode } from '../../../../../providers';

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

// info 页面参数配置
export type CommonFilesWindowParams = {
  rootType?: CommonFilesRootType;
};

// info 常用文件查看方式选项
export type CommonFilesViewModeOption = {
  label: string;
  value: DesktopFileViewMode;
};
