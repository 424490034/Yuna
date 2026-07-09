import {
  FileDiff,
  gitCommitHashToDiff,
  gitCommitHashToTwoDiff,
} from '../../../../../git/gitDiff';
import { LogicFuncProps } from '../../../../router';
import { BasicsProject } from '../../../../store/project/basicsProject';

export type ProjectGitCommitDiffRequest = {
  id: number;
  commitHash: string;
};

export type ProjectGitCommitDiffResponse = {
  html: string;
  diffs?: FileDiff[];
};

type ProjectGitCommitDiffPackageProps = LogicFuncProps<
  ProjectGitCommitDiffResponse,
  ProjectGitCommitDiffRequest
>;

export default async function (
  requestData: ProjectGitCommitDiffPackageProps,
): Promise<ProjectGitCommitDiffResponse> {
  const {
    requestBody: {
      body: { id, commitHash },
    },
  } = requestData;

  // info 根据项目id查询详情
  const detail = await BasicsProject.get(id);

  if (detail) {
    let diffs;
    try {
      diffs = await gitCommitHashToTwoDiff({
        projectPath: detail.projectLocalPath,
        commitHash,
      });
    } catch {
      diffs = undefined;
    }

    const html = await gitCommitHashToDiff({
      projectPath: detail.projectLocalPath,
      commitHash,
    });

    return {
      html,
      diffs,
    };
  } else {
    throw '未查询到详细项目';
  }
}
