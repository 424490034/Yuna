import { simpleGit, type SimpleGit } from 'simple-git';
import { isGitRepository } from '.';

type CherryPickCommitToBranchProps = {
  projectPath: string;
  commitHash: string;
};

export async function gitCommitHashToDiff({
  projectPath,
  commitHash,
}: CherryPickCommitToBranchProps): Promise<string> {
  const isGit = await isGitRepository(projectPath);

  if (!isGit) {
    throw '未检测到git项目';
  }

  const git: SimpleGit = simpleGit(projectPath);

  // const diff = await git.show([commitHash]);

  // 获取合并提交与其父提交之间的文件差异
  const diff = await git.diff([`${commitHash}^`, commitHash]);

  return diff;
}

type CherryPickCommitToTwoDiffProps = {
  projectPath: string;
  commitHash: string;
};

export type FileDiff = {
  filePath: string;
  oldContent: string;
  newContent: string;
  additions?: number;
  deletions?: number;
  type: string;
};

export async function gitCommitHashToTwoDiff({
  projectPath,
  commitHash,
}: CherryPickCommitToTwoDiffProps): Promise<FileDiff[]> {
  const isGit = await isGitRepository(projectPath);

  if (!isGit) {
    throw '未检测到git项目';
  }

  const git: SimpleGit = simpleGit(projectPath);

  // 获取提交的文件差异
  const diffSummary = await git.diffSummary([`${commitHash}^`, commitHash]);

  const diffs = await Promise.all(
    diffSummary.files.map(async (file) => {
      const oldContent = await git
        .show([`${commitHash}^:${file.file}`])
        .catch(() => '');
      const newContent = await git.show([`${commitHash}:${file.file}`]);
      if (file.binary) {
        return {
          filePath: file.file,
          oldContent,
          newContent,
          type: 'image',
        };
      }

      return {
        filePath: file.file,
        oldContent,
        newContent,
        additions: file.insertions,
        deletions: file.deletions,
        type: 'file',
      };
    })
  );

  return diffs;
}
