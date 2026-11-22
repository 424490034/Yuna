import { simpleGit, type SimpleGit } from 'simple-git';
import { isGitRepository } from '.';

/**
 * 获取指定项目路径下 Git 仓库的大小.
 * @param projectPath - 项目路径
 * @returns 仓库的大小，单位为字节
 */
export async function getGitRepositorySize(
  projectPath: string
): Promise<string> {
  const isGit = await isGitRepository(projectPath);

  if (!isGit) {
    throw '未检测到git项目';
  }

  const git: SimpleGit = simpleGit(projectPath);

  try {
    // 执行 Git 命令获取仓库大小
    const output = await git.raw(['count-objects', '-vH']);

    // 解析 Git 命令输出以获取仓库大小
    const outputLines = output.split('\n');
    let sizeInBytes = 0;

    for (const line of outputLines) {
      if (line.startsWith('size-pack:')) {
        const sizePack = line.split(':')[1].trim();
        sizeInBytes = parseSize(sizePack);
        break;
      }
    }

    return formatBytes(sizeInBytes);
  } catch {
    return '0B';
  }
}

/**
 * 将大小字符串转换为字节数.
 * @param sizeStr - 大小字符串（例如 "100 KiB", "2.5 MiB"）
 * @returns 大小的字节数
 */
function parseSize(sizeStr: string): number {
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
  const [size, unit] = sizeStr.split(' ');

  const unitIndex = units.indexOf(unit);
  if (unitIndex === -1) {
    throw new Error(`Unknown size unit: ${unit}`);
  }

  return parseFloat(size) * Math.pow(1024, unitIndex);
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';

  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));

  return parseFloat((bytes / Math.pow(1024, i)).toFixed(2)) + ' ' + units[i];
}
