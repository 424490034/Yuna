import { SystemFile } from '../../consts/fileType';
import { SystemFileKeys } from '../../consts/fileType/type';
import { isExistFolder } from '../node/utils';
import { BasicsProject } from '../nodeServer/store/project/basicsProject';

export async function projectPathVerify(
  filePath: string
): Promise<SystemFile | false> {
  // info 获取所有已配置路由
  const projectList = (await BasicsProject.queryAll()) ?? [];

  // info 判断是否被系统已配置
  const isConfigProject =
    projectList.filter((item) => {
      const localpath = item.projectLocalPath.replaceAll('/', '\\');
      return localpath === filePath;
    }).length > 0;

  if (isConfigProject) {
    return {
      type: SystemFileKeys.ProjectFolder,
      isConfigProject,
      isHave: true,
      path: filePath,
    };
  } else {
    // info 未查询为配置路径 最后检查是否有package.json
    const isHavePackage = (await isExistFolder(
      `${filePath}\\package.json`
    )) as boolean;

    // info 为前端项目 可进行创建操作
    if (isHavePackage) {
      return {
        type: SystemFileKeys.ProjectFolder,
        isConfigProject,
        isHave: true,
        path: filePath,
      };
    }
  }

  return false;
}
