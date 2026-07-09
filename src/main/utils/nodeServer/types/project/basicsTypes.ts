/**
 * info 基础数据类型集合
 */

import { ProjectTypeKeys } from '../../../../../renderer/src/consts/projectType/projectType';
import { OpenOrderCompType } from '../../../../../renderer/src/features/project/consts/openOrderType';
import { ProjectOrderSvg } from '../../../../../renderer/src/features/project/consts/svg';
import { PackageJson } from '../../../../../renderer/src/types';
import { CreateProjectModel } from './createTypes';

// info web基础项目详情获取
export type WebGitInfo = {
  gitPath: string;
  localPath: string;
};

export type InitQuickStart = Omit<QuickStart, 'x' | 'y' | 'w' | 'h' | 'id'>;

// info 快捷启动类型
export type QuickStart = {
  type: OpenOrderCompType;
  order?: string;
  title?: string;
  svg?: ProjectOrderSvg;
  id: number;
  i: string;
  x: number;
  y: number;
  w: number;
  h: number;
  mid?: string;
};

// info 项目基础类型 暂等同于创建时模型
export type ProjectModel = {
  configOrderNum?: number;
  projectOrderNum?: number;
  startTrackNum?: number;
  quickStartList?: QuickStart[];
  isTop?: 0 | 1;
} & CreateProjectModel;

export type CreateProjectInfo = {
  gitName: string;
  packageScripts?: PackageJson;
  gitBranchList: string[];
  projectType?: ProjectTypeKeys;
};

export type LocalProjectInfo = {
  packageScripts?: PackageJson;
  gitBranchList: string[];
  projectType?: ProjectTypeKeys;
};
