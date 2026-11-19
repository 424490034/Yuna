import {
  closeSync,
  fstatSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  writeSync,
} from 'node:fs';
import path from 'node:path';

/**
 * 读取 journal 文件，文件不存在时返回 null
 * @param filePath journal 路径
 * @returns 文件内容或 null
 */
export const readJournalFile = (filePath: string): string | null => {
  try {
    return readFileSync(filePath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw error;
  }
};

/**
 * 尽力同步目录项，Windows 不支持目录句柄时跳过
 * @param directory 目录路径
 */
const syncDirectory = (directory: string): void => {
  if (process.platform === 'win32') {
    return;
  }
  let fd: number | null = null;
  try {
    fd = openSync(directory, 'r');
    fsyncSync(fd);
  } catch {
    // 目录不可同步时由文件级 fsync 保证
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        // 关闭失败时忽略
      }
    }
  }
};

/**
 * 读取文件末尾分隔符，避免截断行与新记录拼接
 * @param filePath journal 路径
 * @returns 空字符串或换行符
 */
const readAppendSeparator = (filePath: string): string => {
  let fd: number | null = null;
  try {
    fd = openSync(filePath, 'r');
    const size = fstatSync(fd).size;
    if (size === 0) {
      return '';
    }
    const buffer = Buffer.alloc(1);
    readSync(fd, buffer, 0, 1, size - 1);
    return buffer[0] === 0x0a ? '' : '\n';
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return '';
    }
    throw error;
  } finally {
    if (fd !== null) {
      closeSync(fd);
    }
  }
};

/**
 * 追加文本到 journal
 * @param filePath journal 路径
 * @param payload 待追加文本
 * @param durable 是否立即 fsync
 */
export const appendJournalText = (
  filePath: string,
  payload: string,
  durable = true,
): void => {
  if (!payload) {
    return;
  }
  mkdirSync(path.dirname(filePath), { recursive: true });
  const separator = readAppendSeparator(filePath);
  const fd = openSync(filePath, 'a');
  try {
    writeSync(fd, `${separator}${payload}`, null, 'utf8');
    if (durable) {
      fsyncSync(fd);
    }
  } finally {
    closeSync(fd);
  }
};

/**
 * 同步 journal 文件到磁盘，文件不存在时忽略
 * @param filePath journal 路径
 */
export const fsyncJournalFile = (filePath: string): void => {
  let fd: number | null = null;
  try {
    fd = openSync(filePath, 'a');
    fsyncSync(fd);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return;
    }
    throw error;
  } finally {
    if (fd !== null) {
      closeSync(fd);
    }
  }
};

/**
 * 原子重写 journal
 * 临时文件完成 fsync 后 rename 覆盖目标文件，避免产生半文件
 * @param filePath journal 路径
 * @param payload 完整文本
 */
export const rewriteJournalFile = (
  filePath: string,
  payload: string,
): void => {
  const directory = path.dirname(filePath);
  mkdirSync(directory, { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    const fd = openSync(tempPath, 'w');
    try {
      writeSync(fd, payload, null, 'utf8');
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tempPath, filePath);
    syncDirectory(directory);
  } catch (error) {
    rmSync(tempPath, { force: true });
    throw error;
  }
};
