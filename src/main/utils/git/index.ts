import { exec } from 'child_process';
import {
  simpleGit,
  type BranchSummary,
  type DefaultLogFields,
  type SimpleGit,
} from 'simple-git';
import { joinCommitPath } from './commitCodePointCore';

/**
 * 检查系统中是否安装了 Git.
 * @returns 如果 Git 安装返回 true，否则返回 false
 */
export async function isGitInstalled(): Promise<boolean> {
  try {
    await new Promise<void>((resolve, reject) => {
      exec('git --version', (error) => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });
    return true;
  } catch {
    return false;
  }
}

// info 获取项目是否存在git
export async function isGitRepository(projectPath: string) {
  const git: SimpleGit = simpleGit(projectPath);

  try {
    const isRepo = await git.checkIsRepo();
    return isRepo;
  } catch {
    return false;
  }
}

// info 获取项目当前分支
export async function getCurrentBranchStatus(projectPath: string) {
  const isGit = await isGitRepository(projectPath);

  if (!isGit) {
    return null;
  }

  const git: SimpleGit = simpleGit(projectPath);

  try {
    const statusSummary = await git.status();
    return statusSummary; // 返回当前分支
  } catch {
    return null;
  }
}

// info 获取项目对应分支指定commit提交数量
type GetRecentCommitsProps = {
  projectPath: string;
  branch: string;
  limit?: number;
};

export async function getRecentCommits({
  projectPath,
  branch,
  limit = 100,
}: GetRecentCommitsProps) {
  const isGit = await isGitRepository(projectPath);

  if (!isGit) {
    throw '未检测到git项目';
  }

  const git: SimpleGit = simpleGit(projectPath);

  try {
    const log = await git.log({ from: branch, maxCount: limit });
    return log.all; // 返回最近的提交日志
  } catch {
    return null;
  }
}

type GetContributorsWithCommitCountsProps = {
  projectPath: string;
  branch: string;
  since?: string;
  until?: string;
};

interface ContributorStats {
  [author: string]: number;
}

// info 获取项目所有贡献者和对应的commit数量
// info 未指定时间默认从第一个commit创建统计
export async function getContributorsWithCommitCounts({
  projectPath,
  branch,
  since, // '2024-01-01'
  until, // '2024-06-01'
}: GetContributorsWithCommitCountsProps) {
  const isGit = await isGitRepository(projectPath);

  if (!isGit) {
    throw '未检测到git项目';
  }

  const git: SimpleGit = simpleGit(projectPath);

  try {
    const log = await git.log({
      from: branch,
      '--since': since,
      '--until': until,
    });
    const contributors: ContributorStats = {};

    log.all.forEach((commit) => {
      const author: string = commit.author_name;
      if (!contributors[author]) {
        contributors[author] = 1;
      } else {
        contributors[author]++;
      }
    });

    return contributors;
  } catch {
    return null;
  }
}

export type BranchInfo = {
  localBranches: string[];
  remoteBranches: string[];
};

// info 获取对应项目所有分支和对应远程分支
export async function getBranchInfo(
  projectPath: string,
): Promise<BranchInfo | null> {
  const isGit = await isGitRepository(projectPath);

  if (!isGit) {
    throw '未检测到git项目';
  }

  const git: SimpleGit = simpleGit(projectPath);

  try {
    const branchSummary: BranchSummary = await git.branch();
    const localBranches: string[] = branchSummary.all.filter(
      (branch) => !branch.startsWith('remotes/'),
    );
    const remoteBranches: string[] = branchSummary.all.filter((branch) =>
      branch.startsWith('remotes/'),
    );

    return { localBranches, remoteBranches };
  } catch {
    return null;
  }
}

type FileOrFolderInfo = {
  name: string;
  latestCommitMessage: string | null;
};

// info 获取根目录下所有文件和文件夹以及对应的最近一次 commit 消息记录
export async function getFilesAndFoldersWithCommitMessages(
  projectPath: string,
  folderPath = '',
): Promise<FileOrFolderInfo[] | null> {
  const isGit = await isGitRepository(projectPath);

  if (!isGit) {
    throw '未检测到git项目';
  }

  const git: SimpleGit = simpleGit(projectPath);

  try {
    // 获取文件和文件夹列表
    const lsTreeOutput: string = await git.raw([
      'ls-tree',
      '-r',
      '--name-only',
      'HEAD',
    ]);
    const filesAndFolders: string[] = lsTreeOutput.split('\n').filter(Boolean);

    // 获取每个文件和文件夹的最近一次 commit 消息记录
    const filesAndFoldersWithCommits: FileOrFolderInfo[] = await Promise.all(
      filesAndFolders.map(async (name: string) => {
        const log = await git.log<DefaultLogFields>({
          file: joinCommitPath([folderPath, name]),
          maxCount: 1,
        });
        const latestCommitMessage: string | null = log.latest?.message ?? null;
        return { name, latestCommitMessage };
      }),
    );

    return filesAndFoldersWithCommits;
  } catch {
    return null;
  }
}

// info 检查当前项目是否有未提交的文件改动
export async function checkUncommittedChanges(
  projectPath: string,
): Promise<boolean | null> {
  const isGit = await isGitRepository(projectPath);

  if (!isGit) {
    throw '未检测到git项目';
  }

  const git: SimpleGit = simpleGit(projectPath);

  try {
    // 执行 git status 命令检查当前项目的状态
    const statusSummary = await git.status();

    // 如果有未提交的文件改动，则返回 true，否则返回 false
    return statusSummary.files.length > 0;
  } catch {
    return null;
  }
}

/**
 * 获取指定项目路径下特定分支的总提交次数.
 * @param projectPath - 项目路径
 * @param branches - 需要统计的分支名称数组
 * @returns 特定分支的总提交次数
 */
export async function getTotalCommitCountForBranches(
  projectPath: string,
  branches: string[],
): Promise<number> {
  const git: SimpleGit = simpleGit(projectPath);

  try {
    // 使用 reduce 遍历指定的分支，获取每个分支的提交次数并累计
    const totalCommits = await branches.reduce(async (accP, branch) => {
      const acc = await accP;
      const log = await git.log([branch]);
      return acc + log.total;
    }, Promise.resolve(0));

    return totalCommits;
  } catch {
    return 0;
  }
}

type GetCommitsByDateRangeProps = {
  projectPath: string;
  branch?: string;
  since: string;
  until: string;
  author?: string;
};

// info 获取项目对应分支指定时间段的提交记录
export async function getCommitsByDateRange({
  projectPath,
  branch,
  since,
  until,
  author,
}: GetCommitsByDateRangeProps) {
  const isGit = await isGitRepository(projectPath);

  if (!isGit) {
    throw '未检测到git项目';
  }

  const git: SimpleGit = simpleGit(projectPath);

  try {
    const logOptions: Record<string, string> & { from?: string } = {
      '--since': since,
      '--until': until,
    };

    if (branch) {
      logOptions.from = branch;
    }

    if (author) {
      logOptions['--author'] = author;
    }

    const log = await git.log(logOptions);
    return log.all;
  } catch {
    return null;
  }
}

// info 获取项目git用户名
export async function getGitConfigUserName(projectPath: string) {
  const isGit = await isGitRepository(projectPath);

  if (!isGit) {
    return null;
  }

  const git: SimpleGit = simpleGit(projectPath);

  try {
    const userName = await git.raw(['config', 'user.name']);
    return userName.trim();
  } catch {
    return null;
  }
}
