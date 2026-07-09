import { ProjectTypeKeys } from '../../../../../renderer/src/consts/projectType/projectType';
import { PackageJson } from '../../../../../renderer/src/types';
import { ProjectModel } from './basicsTypes';

// info 查询附加额外统计参数 + 项目模型
export type QueryProjectModel = ProjectModel &
  WEBProjectStat & {
    backlogStat: number; // desc 待办事项统计
  };

type WEBProjectStat = {
  packageScripts?: PackageJson;
  gitBranchList?: string[];
  projectType?: ProjectTypeKeys;
};
