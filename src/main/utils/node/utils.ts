import fs from 'fs';
import path from 'path';
import { ArrayMap } from '../nodeServer/utils/promiseMap';
import { CACHE_PATH, LOG_PATH } from '../../config/folderAssets';
import { debugLogger } from '../logger';

/**
 * @function 检查指定路径是否存在
 * @param path 判断路径是否存在
 * @param callback 回调函数
 */
export function isExistFolder(
  path: string,
  callback?: (err: NodeJS.ErrnoException | null, path: string) => void,
) {
  return new Promise((resolve) => {
    // 判断文件/目录是否存在
    fs.access(path, (err) => {
      if (callback) {
        callback(err, path);
      }
      if (err) {
        resolve(false);
      } else {
        resolve(true);
      }
    });
  });
}

export async function mkdirFolder(folderPath: string) {
  if (!fs.existsSync(folderPath)) {
    fs.mkdirSync(folderPath);
  }
}

/**
 * 检查文件是否存在
 * @param path - 文件路径
 */
export const isExistFile = (path: string): boolean => fs.existsSync(path);

// desc 检查文件是否为文件夹
export const isStatFolder = (path: string): boolean =>
  fs.statSync(path).isDirectory();

// desc 检查文件是否为文件
export const isStatFile = (path: string): boolean => {
  return fs.statSync(path).isFile();
};
/**
 * @function 读取本地文件
 * @param filePath
 */
export function readFile(
  filePath: string,
  callback?: (err: NodeJS.ErrnoException | null) => void,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    fs.readFile(filePath, (err, data) => {
      if (err) {
        if (callback) {
          callback(err);
          reject();
        }
      }
      resolve(data);
    });
  });
}

/**
 * @function 读取本地文件-字符串
 * @param filePath
 */
export function readFileStr(
  filePath: string,
  callback?: (err: NodeJS.ErrnoException | null) => void,
): Promise<string> {
  return new Promise((resolve, reject) => {
    fs.readFile(filePath, { encoding: 'utf-8' }, (err, data) => {
      if (err) {
        if (callback) {
          callback(err);
          reject();
        }
      }
      resolve(data);
    });
  });
}

export function readFileBase64(
  filePath: string,
  callback?: (err: NodeJS.ErrnoException | null) => void,
): Promise<string> {
  return new Promise((resolve, reject) => {
    fs.readFile(filePath, { encoding: 'base64' }, (err, data) => {
      if (err) {
        if (callback) {
          callback(err);
          reject();
        }
      }
      resolve(data);
    });
  });
}

/**
 *检查指定目录是否为空
 *
 * @param {string} [dir=(process as unknown as NodeJS.Process).cwd()]
 * @returns 若为空目录则返回true；反之则返回false
 */
export function isEmptyFolder(
  dir = (process as unknown as NodeJS.Process).cwd(),
) {
  const currentDir = fs.readdirSync(dir);
  return currentDir.length === 0;
}

// info 递归读取目录内容
export function readDirectoryRecursivelySync(
  dir: string,
  maxDepth: number,
  currentDepth = 0,
  fileList: string[] = [],
): string[] {
  if (currentDepth > maxDepth) {
    return fileList;
  }

  const files = fs.readdirSync(dir);

  files.forEach((file) => {
    const filePath = path.join(dir, file);
    const stat = fs.statSync(filePath);

    if (stat.isDirectory()) {
      // 递归处理目录，直到达到最大层级
      readDirectoryRecursivelySync(
        filePath,
        maxDepth,
        currentDepth + 1,
        fileList,
      );
    } else {
      // 如果是文件，添加到文件列表
      fileList.push(filePath);
    }
  });

  return fileList;
}

// info 删除指定文件夹下文件
export function deleteFolderRecursive(folderPath: string) {
  if (fs.existsSync(folderPath)) {
    fs.readdir(folderPath, (err, files) => {
      if (err) return;
      ArrayMap({
        list: files,
        callback: async (res) => {
          await fs.rm(
            `${folderPath}/${res}`.replaceAll('/', '\\'),
            { force: true },
            () => '',
          );
        },
      });
    });
  }
}

/**
 * 删除指定路径的文件
 * @param filePath 要删除的文件路径
 */
export async function unlinkFile(filePath: string) {
  try {
    fs.unlinkSync(filePath);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(`删除文件 ${filePath} 失败:`, err);
  }
}

// info 检查并创建文件夹和文件
export function ensureFileExists(filePath: string, isCreateFile = false): void {
  // 获取文件夹路径
  const dirPath = path.dirname(filePath);

  // 检查文件夹是否存在，如果不存在，则创建文件夹
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }

  // 检查文件是否存在，如果不存在，则创建一个空文件
  if (!fs.existsSync(filePath) && isCreateFile) {
    fs.writeFileSync(filePath, '', 'utf8'); // 创建空文件
  }
}

// info 获取文件名称
export function getFileName(filePath: string) {
  return path.basename(filePath, path.extname(filePath));
}

// info 判断多个路径是否存在
export function allFilesExist(paths: string[]) {
  return paths.every(fs.existsSync);
}

// info 清理缓存文件夹下的所有文件
export function cleanCacheFolder() {
  deleteFolderRecursive(CACHE_PATH);
}

// info 日志自动删除任务
export function cleanExpiredLogs() {
  // 获取当前日期并标准化到当日0点
  const currentDate = new Date();
  currentDate.setHours(0, 0, 0, 0);

  // 计算七天前的临界日期（包含当天）
  const cutoffDate = new Date(currentDate);
  cutoffDate.setDate(cutoffDate.getDate() - 7);

  try {
    // 读取日志目录
    const dirEntries = fs.readdirSync(LOG_PATH, { withFileTypes: true });

    for (const dirent of dirEntries) {
      if (dirent.isDirectory()) {
        const folderName = dirent.name;
        const folderPath = path.join(LOG_PATH, folderName);

        try {
          // 解析文件夹名称中的日期
          const [year, month, day] = folderName.split('-').map(Number);
          const folderDate = new Date(year, month - 1, day);
          folderDate.setHours(0, 0, 0, 0); // 标准化时间

          // 验证日期有效性并比较
          if (
            folderDate instanceof Date &&
            !isNaN(folderDate as unknown as number) &&
            folderDate <= cutoffDate
          ) {
            // 递归删除目录及内容
            fs.rmSync(folderPath, { recursive: true, force: true });
            debugLogger.log(`已删除过期日志：${folderPath}`);
          }
        } catch (e) {
          debugLogger.warn(`跳过无效目录：${folderPath}`, e);
        }
      }
    }
  } catch (error) {
    debugLogger.error('日志清理失败：', error);
  }
}
