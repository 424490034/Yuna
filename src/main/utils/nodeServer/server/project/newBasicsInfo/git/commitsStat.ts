import { getCurrentBranchStatus } from '../../../../../git';
import {
  Contributor,
  getCommitContributors,
} from '../../../../../git/gitCommitStat';
import { LogicFuncProps } from '../../../../router';
import { BasicsProject } from '../../../../store/project/basicsProject';

export type ProjectGitCommitsStatRequest = {
  id: number;
  branch: string;
};

export type ProjectGitCommitsStatResponse = {
  statList: Contributor[];
  total: number;
};

type ProjectGitCommitsStatPackageProps = LogicFuncProps<
  ProjectGitCommitsStatResponse,
  ProjectGitCommitsStatRequest
>;

export default async function (
  requestData: ProjectGitCommitsStatPackageProps,
): Promise<ProjectGitCommitsStatResponse> {
  const {
    requestBody: {
      body: { id, branch },
    },
  } = requestData;

  // info 根据项目id查询详情
  const detail = await BasicsProject.get(id);

  if (detail) {
    // info 获取当前选中分支
    const branchStatus = await getCurrentBranchStatus(detail.projectLocalPath);

    const statList = await getCommitContributors({
      projectPath: detail.projectLocalPath,
      branch: branch || (branchStatus?.current as string),
    });

    const total = statList.reduce((acc: number, data: Contributor) => {
      if (+data.commits) {
        return acc + +data.commits;
      }
      return acc;
    }, 0);
    return {
      statList,
      total,
    };
  } else {
    throw '未查询到详细项目';
  }
}
