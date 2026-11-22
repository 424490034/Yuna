import { simpleGit, type SimpleGit } from 'simple-git';
import { isGitRepository } from '.';

type CherryPickCommitToBranchProps = {
  projectPath: string;
  commitHash: string;
  targetBranch: string;
};

export async function cherryPickCommitToBranch({
  projectPath,
  commitHash,
  targetBranch,
}: CherryPickCommitToBranchProps): Promise<void> {
  const isGit = await isGitRepository(projectPath);

  if (!isGit) {
    throw '未检测到git项目';
  }

  const git: SimpleGit = simpleGit(projectPath);

  // 确保工作目录是干净的
  const status = await git.status();
  if (!status.isClean()) {
    throw new Error('工作台未清空,无法进行提交');
  }

  // 切换到目标分支
  await git.checkout(targetBranch);

  // 执行cherry-pick操作
  await git.raw(['cherry-pick', commitHash]);
}
