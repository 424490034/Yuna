import {
  simpleGit,
  type DefaultLogFields,
  type SimpleGit,
} from 'simple-git';
import { timeDifferenceFromNow } from '../utils/time';
import dayjs from 'dayjs';

export type GitlogOptions2 = {
  repo: string; // 仓库路径，必填字段
  number?: number; // 要返回的提交记录数量，默认为 10
  since?: string; // 显示更晚于指定日期的提交记录
  until?: string; // 显示更早于指定日期的提交记录
  author?: string; // 限制提交记录输出，只显示符合指定模式的作者信息
  committer?: string; // 限制提交记录输出，只显示符合指定模式的提交者信息
  nameStatus?: boolean; // 是否返回文件名和状态信息，默认为 true
  findCopiesHarder?: boolean; // 是否更严格地识别文件复制，默认为 false
  includeMergeCommitFiles?: boolean; // 是否包含合并提交中的文件，默认为 false
  all?: boolean; // 是否在所有分支上查找提交记录，默认为 false
  branch?: string; // 指定要查看的分支或修订范围，默认为当前分支和 HEAD（即指向当前提交的整个历史）
  fileLineRange?: string; // 获取只影响给定文件的特定行范围的提交记录的可选字段
  file?: string; // git log 命令的可选文件过滤器
};

type GetRecentCommitsIndexProps = {
  projectPath: string;
  branch: string;
  startIndex?: number;
  endIndex?: number;
  messageText?: string;
  authorText?: string;
};

export type CommitList = {
  abbrevHash: string;
  hash: string;
  subject: string;
  authorName: string;
  authorDate: string;
  commitTime: string;
  date: string;
  message: string;
  messageBody?: string;
};

export async function getProjectCommit({
  projectPath,
  branch,
  endIndex = 300,
  messageText,
  authorText,
}: GetRecentCommitsIndexProps): Promise<{ total: number; list: CommitList[] }> {
  const git = simpleGit(projectPath);

  await git.status();

  await git.fetch();

  const order = [
    `${branch}`,
    authorText ? `--author=${authorText}` : false,
    `--max-count=${endIndex}`,
    messageText ? `--grep=${messageText}` : false,
  ].filter((item) => !!item) as string[];

  const data = await git.log(order);

  const list = data.all.map((item: DefaultLogFields) => {
    return {
      ...item,
      message: item.message,
      commitTime: timeDifferenceFromNow(
        dayjs(item.date).format('YYYY-MM-DD HH:hh:ss')
      ),
      abbrevHash: item.hash,
      subject: item.message,
      authorName: item.author_name,
      authorDate: item.date,
      messageBody: item.body,
    };
  }) as CommitList[];

  return {
    list,
    total: data.total,
  };
}

export type CommitInfo = {
  hash: string;
  author: string;
  date: string;
  message: string;
};

export async function getSimpleGitLatestCommit(
  projectPath: string
): Promise<CommitList> {
  try {
    const git: SimpleGit = simpleGit(projectPath);
    const log = await git.log({ n: 1, '--pretty': 'fuller' });

    if (log.all.length > 0) {
      const latestCommit = log.all[0];

      return {
        hash: latestCommit.hash,
        date: latestCommit.date,
        message: latestCommit.message,
        abbrevHash: latestCommit.hash,
        subject: latestCommit.message,
        authorName: latestCommit.author_name,
        authorDate: latestCommit.date,
        messageBody: latestCommit.body,
        commitTime: timeDifferenceFromNow(
          dayjs(latestCommit.date).format('YYYY-MM-DD HH:hh:ss')
        ),
      };
    } else {
      throw '未查询到最新commit日志';
    }
  } catch {
    throw '日志获取异常';
  }
}
