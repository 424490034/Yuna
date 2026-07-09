/**
 * info 创建项目数据类型集合
 */

import { InstallNodeModulesTypeKeys } from '../../../../../renderer/src/consts/projectType/installType';
import { ProjectTypeKeys } from '../../../../../renderer/src/consts/projectType/projectType';
import { WebProjectTypeKeys } from '../../../../../renderer/src/consts/projectType/webProjectType';
import { CustomOrders } from '../../../../../renderer/src/types';

export type CreateProjectRequest = Omit<
  CreateProjectModel,
  'id' | 'createTime'
>;

export type CreateProjectModel = CreateJavaScriptModel & {
  gitServePath?: string; // desc git远程地址
  projectName: string; // desc 项目名称
  projectPath?: string; // desc 项目路径 已projectLocalPath为准
  projectType: ProjectTypeKeys; // desc 项目类型
  projectLocalPath: string; // desc 项目本地路径
  isTray?: boolean; // info 是否添加到项目托盘中

  // warning 以下字段暂属于规划中字段
  customOrders: CustomOrders; // desc 当前项目自定义指令 主要用于定制化指令

  // warning 以下字段为创建后后台补充字段
  id: number; // desc 项目id
  createTime?: number;
  updateTime?: number;
};

export type CreateJavaScriptModel = {
  // info projectType === js专属内容
  webInitInstall?: boolean; // desc 是否初始化安装依赖
  installType?: InstallNodeModulesTypeKeys; // desc 依赖安装所用工具类型
  webProjectType?: WebProjectTypeKeys; // desc web项目类型
  webInitStart?: string; // desc web项目默认启动指令
  webInitBuild?: string; // desc web项目默认构建指令
};

export type InsertProjectMainSql = {
  gitServePath?: string; // desc git远程地址
  projectName: string; // desc 项目名称
  projectPath?: string; // desc 项目路径 已projectLocalPath为准
  projectType: ProjectTypeKeys; // desc 项目类型
  projectLocalPath: string; // desc 项目本地路径
  isTray?: boolean; // info 是否添加到项目托盘中
  isTop?: number; // info 是否置顶展示
  createTime?: number;
  updateTime?: number;
};

export type InsertProjectWebSql = CreateJavaScriptModel & {
  project_id: number;
};
