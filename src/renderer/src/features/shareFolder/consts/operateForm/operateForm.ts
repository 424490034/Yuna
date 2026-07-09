import { OperateFolderType } from './operateFolderType';

export enum ShareFolderOperateFormKeys {
  Path = 'sharePath',
  Type = 'fileType',
  Name = 'name',
  RoutePrefix = 'routePrefix',
}

export const ShareFolderOperateFormDict = {
  [ShareFolderOperateFormKeys.Path]: '共享文件',
  [ShareFolderOperateFormKeys.Type]: '共享类型',
  [ShareFolderOperateFormKeys.Name]: '任务名称',
  [ShareFolderOperateFormKeys.RoutePrefix]: '路由前缀',
};

export type ShareFolderOperateFormValues = {
  [ShareFolderOperateFormKeys.Name]: string;
  [ShareFolderOperateFormKeys.Path]: string;
  [ShareFolderOperateFormKeys.Type]: OperateFolderType;
  [ShareFolderOperateFormKeys.RoutePrefix]?: string;
};
