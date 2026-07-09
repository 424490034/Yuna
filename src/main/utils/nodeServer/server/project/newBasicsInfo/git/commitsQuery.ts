import { getCurrentBranchStatus } from '../../../../../git';
import { LogicFuncProps } from '../../../../router';
import { BasicsProject } from '../../../../store/project/basicsProject';
import { CommitList, getProjectCommit } from '../../../../../git/gitCommit';
import {
  CommitsLogSize,
  CommitsLogSizeToIndex,
} from '../../../../types/project/git/commitsLogSize';

export type ProjectCommitInfoRequest = {
  id: number;
  branch: {
    branch?: string;
    size?: CommitsLogSize;
    messageText?: string;
    authorText?: string;
  };
};

export type ProjectCommitInfoResponse = {
  commits: CommitList[];
  commitTotal: number;
};

type ProjectCommitInfoPackageProps = LogicFuncProps<
  ProjectCommitInfoResponse,
  ProjectCommitInfoRequest
>;

export default async function (
  requestData: ProjectCommitInfoPackageProps,
): Promise<ProjectCommitInfoResponse> {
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

    // info 获取最近的commit
    const { list: commits, total } = await getProjectCommit({
      projectPath: detail.projectLocalPath,
      branch: branch?.branch || (branchStatus?.current as string),
      endIndex:
        CommitsLogSizeToIndex[
          (branch.size ||
            CommitsLogSize.Max) as keyof typeof CommitsLogSizeToIndex
        ],
      messageText: branch?.messageText,
      authorText: branch?.authorText,
    });

    // const commits = await getRecentCommitsIndex({
    //   projectPath: detail.projectLocalPath,
    //   branch: branch?.branch || (branchStatus?.current as string),
    //   startIndex: page * 100 - 101 <= 0 ? 0 : page * 100 - 101,
    //   endIndex: page * 100 - 1 > commitTotal ? commitTotal : page * 100 - 1,
    // });

    return {
      commits,
      commitTotal: total,
    };
  } else {
    throw '未查询到详细项目';
  }
}
