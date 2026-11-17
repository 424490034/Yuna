import { simpleGit, type SimpleGit } from 'simple-git';
import path from 'path';
import fs from 'fs';
import { Dirent } from 'fs';
import { timeDifferenceFromNow } from '../utils/time';
import { isGitRepository } from '.';

/**
 * 文件和文件夹信息接口
 */
export type FileInfo = {
  name: string;
  isDirectory: boolean;
  commitMessage?: string;
  commitTime?: string;
  commitUser?: string;
};

/**
 * info 仅当前分支
 * info 获取指定项目路径下的文件和文件夹及其对应的最新commit消息.
 * @param projectPath - 项目路径
 * @returns 文件和文件夹及其对应的最新commit消息
 */
export async function getLatestCommitMessages(
  projectPath: string,
  childFilePath?: string,
  ignoreList: string[] = ['node_modules', '.git']
): Promise<FileInfo[]> {
  const isGit = await isGitRepository(projectPath);

  if (!isGit) {
    throw '未检测到git项目';
  }

  const git: SimpleGit = simpleGit(projectPath);

  // 获取指定路径下的文件和文件夹
  const getFilesAndFolders = (dir: string): Promise<Dirent[]> => {
    return new Promise((resolve, reject) => {
      fs.readdir(dir, { withFileTypes: true }, (err, items) => {
        if (err) {
          return reject(err);
        }
        resolve(items);
      });
    });
  };

  // 获取最新commit消息
  const getLatestCommitMessage = async (
    filePath: string
  ): Promise<
    | {
        message: string;
        user: string;
        latest: string;
      }
    | undefined
  > => {
    try {
      const log = await git.log({ file: filePath, maxCount: 1 });

      if (log.latest) {
        const data = {
          message: log.latest.message,
          user: log.latest.author_name,
          latest: timeDifferenceFromNow(log.latest.date),
        };

        return data;
      }

      return;
    } catch {
      return;
    }
  };

  try {
    const items = await getFilesAndFolders(childFilePath || projectPath);

    const fileList = items.filter(
      (item) => ignoreList.indexOf(item.name) === -1
    );

    const results = await Promise.all(
      fileList.map(async (item) => {
        const itemPath = path.join(childFilePath || projectPath, item.name);
        const { message, user, latest } =
          (await getLatestCommitMessage(itemPath)) || {};
        return {
          name: item.name,
          isDirectory: item.isDirectory(),
          commitMessage: message,
          commitTime: latest,
          commitUser: user,
        };
      })
    );

    return results;
  } catch {
    return [];
  }
}

interface FileNode {
  name: string;
  type: 'file' | 'folder';
  latestCommit: string;
  children?: FileNode[];
}
// info 获取指定分支的所有文件 性能开销太大 不推荐使用
export async function getFilesAndFoldersWithCommits(
  repositoryPath: string,
  branch: string,
  projectPath: string
): Promise<FileNode[]> {
  const git: SimpleGit = simpleGit(repositoryPath);

  // Get list of files and folders in the project path on the specified branch
  const tree = await git.raw([
    'ls-tree',
    '-r',
    '--name-only',
    branch,
    projectPath,
  ]);
  const filePaths = tree.split('\n').filter((file) => file);

  // Function to create tree structure
  const buildTree = async (paths: string[]): Promise<FileNode[]> => {
    const root: FileNode[] = [];
    const map: { [key: string]: FileNode } = {};

    for (const path of paths) {
      const parts = path.split('/');
      let currentLevel = root;

      for (const [index, part] of parts.entries()) {
        if (!map[part]) {
          const node: FileNode = {
            name: part,
            type: index === parts.length - 1 ? 'file' : 'folder',
            latestCommit: '',
            children: [],
          };
          map[part] = node;

          if (index === parts.length - 1) {
            const log = await git.log({ file: path, from: branch, n: 1 });
            node.latestCommit = log.latest?.hash || '';
          }

          currentLevel.push(node);
        }

        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        currentLevel = map[part].children!;
      }
    }

    return root;
  };

  return buildTree(filePaths);
}
