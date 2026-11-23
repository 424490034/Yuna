import { simpleGit, type SimpleGit } from 'simple-git';

type PullAndCommitChanges = {
  projectPath: string;
  branch?: string;
  commitMessage: string;
  remote: string;
};

export async function pullAndCommitChanges({
  projectPath,
  branch,
  commitMessage,
  remote = 'origin',
}: PullAndCommitChanges): Promise<void> {
  const git: SimpleGit = simpleGit(projectPath);

  // 确保工作目录是干净的
  const status = await git.status();
  if (!status.isClean()) {
    throw '存在未暂存的文件修改';
  }

  const nowBranch = branch ? branch : (status.current as string);

  // 切换到目标分支
  await git.checkout(nowBranch);

  // 拉取最新代码
  await git.pull(remote, nowBranch);

  // 添加所有更改
  await git.add('.');

  // 提交更改
  await git.commit(commitMessage);

  // 推送到远程仓库
  await git.push(remote, nowBranch);
}
