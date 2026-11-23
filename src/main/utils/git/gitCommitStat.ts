import { simpleGit, type SimpleGit } from 'simple-git';
import { isGitRepository } from '.';

export type Contributor = {
  commits: number;
  name: string;
};

type CommitContributorsToBranchProps = {
  projectPath: string;
  branch: string;
};

export async function getCommitContributors({
  projectPath,
  branch,
}: CommitContributorsToBranchProps): Promise<Contributor[]> {
  const isGit = await isGitRepository(projectPath);

  if (!isGit) {
    throw '未检测到git项目';
  }

  const git: SimpleGit = simpleGit(projectPath);

  // 获取指定分支的贡献者
  const output = await git.raw(['shortlog', '-sn', branch]);

  const contributors = output
    .trim()
    .split('\n')
    .map((line) => {
      const [commits, ...nameParts] = line.trim().split('\t');
      return {
        commits: parseInt(commits.trim(), 10),
        name: nameParts.join(' ').trim(),
      };
    });

  return contributors;
}
