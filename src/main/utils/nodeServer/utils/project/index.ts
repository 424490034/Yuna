import { ProjectTypeKeys } from '../../../../../renderer/src/consts/projectType/projectType';
import { PackageJson } from '../../../../../renderer/src/types';
import { isExistFolder } from '../../../node/utils';
import { ProjectModel } from '../../types/project/basicsTypes';
import { getGitList } from './git';
import { getPackage } from './package';
import { getProjectType } from './projectType';

type ProjectBasicsInfoReturn = {
  status: boolean;
  packageScripts?: PackageJson;
  gitBranchList: string[];
  projectType?: ProjectTypeKeys;
};

export async function projectBasicsInfoGet(
  projectPath: string
): Promise<ProjectBasicsInfoReturn> {
  const isHave = await isExistFolder(projectPath);
  if (!isHave) {
    return {
      gitBranchList: [],
      packageScripts: {} as PackageJson,
      status: false,
    };
  }
  const gitBranchList = (await getGitList(projectPath)) as string[];

  const packageScripts = await getPackage(projectPath);

  const projectType = getProjectType(projectPath);

  return { gitBranchList, packageScripts, projectType, status: true };
}

export async function getProjectPackageAndWeb(
  detail: ProjectModel
): Promise<PackageJson | undefined> {
  const isWeb = detail.projectType === ProjectTypeKeys.Web;
  if (isWeb) {
    // info 获取项目package信息
    const { packageScripts } = await projectBasicsInfoGet(
      detail.projectLocalPath
    );

    return packageScripts;
  }

  return;
}
