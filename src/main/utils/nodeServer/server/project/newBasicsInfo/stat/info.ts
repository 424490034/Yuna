import { LogicFuncProps } from '../../../../router';
import { WebGitInfo } from '../../../../types/project/basicsTypes';
import GitUrlParse from 'git-url-parse';
import { projectBasicsInfoGet } from '../../../../utils/project';

type NewBasicsInfoProps = LogicFuncProps<void, WebGitInfo>;

/**
 * @description 用于新项目创建时本地基础数据获取
 * @param requestData 请求体
 * @returns 返回本地路径和package.json路径
 */
export default async function (requestData: NewBasicsInfoProps) {
  const {
    requestBody: {
      body: { gitPath, localPath },
    },
  } = requestData;

  const gitData = GitUrlParse(gitPath);

  const projectPath = `${localPath}\\${gitData.name}`;

  const { gitBranchList, packageScripts, projectType } =
    await projectBasicsInfoGet(projectPath);
  const gitName = gitData.name;

  return { gitName, gitBranchList, packageScripts, projectType };
}
