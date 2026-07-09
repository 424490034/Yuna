import { LogicFuncProps } from '../../../../router';
import { LocalProjectInfo } from '../../../../types/project/basicsTypes';
import { getGitList } from '../../../../utils/project/git';
import { getPackage } from '../../../../utils/project/package';
import { getProjectType } from '../../../../utils/project/projectType';

type LocalBasicsInfoProps = LogicFuncProps<
  void,
  {
    localPath: string;
  }
>;

/**
 * @description 用于新项目创建时本地项目数据获取
 * @param requestData 请求体
 * @returns 返回本地路径和package.json路径
 */
export default async function (
  requestData: LocalBasicsInfoProps,
): Promise<LocalProjectInfo> {
  const {
    requestBody: {
      body: { localPath },
    },
  } = requestData;
  const gitBranchList = (await getGitList(localPath)) as string[];

  const packageScripts = await getPackage(localPath);

  const projectType = getProjectType(localPath);

  return { gitBranchList, packageScripts, projectType };
}
