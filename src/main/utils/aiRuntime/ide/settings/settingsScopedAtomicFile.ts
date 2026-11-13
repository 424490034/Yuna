// info 项目设置原子写：旧文件备份、临时文件替换与失败回滚
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

// info 原子写文件系统操作（测试可注入内存实现）
export interface AtomicWriteIo {
  // info 创建目录
  mkdir(dir: string): Promise<void>;
  // info 写入文件
  writeFile(file: string, content: string): Promise<void>;
  // info 重命名
  rename(from: string, to: string): Promise<void>;
  // info 删除文件（不存在时静默）
  remove(file: string): Promise<void>;
}

// info 缺省文件系统实现
export const defaultAtomicWriteIo: AtomicWriteIo = {
  async mkdir(dir) {
    await fs.mkdir(dir, { recursive: true });
  },
  async writeFile(file, content) {
    await fs.writeFile(file, content, 'utf8');
  },
  async rename(from, to) {
    await fs.rename(from, to);
  },
  async remove(file) {
    await fs.rm(file, { force: true });
  },
};

// info 临时文件序号
let tempSequence = 0;

// info 是否为文件不存在错误
export function isMissingFileError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as NodeJS.ErrnoException).code === 'ENOENT';
}

// info 安全删除（忽略删除失败）
async function safeRemove(io: AtomicWriteIo, file: string): Promise<void> {
  try {
    await io.remove(file);
  } catch {
    // info 清理失败不覆盖主流程错误
  }
}

// info 原子替换文件：先写临时文件，再备份旧文件并替换，失败回滚旧文件
export async function writeAtomicFile(
  file: string,
  content: string,
  io: AtomicWriteIo = defaultAtomicWriteIo,
): Promise<void> {
  await io.mkdir(path.dirname(file));
  tempSequence += 1;
  const suffix = `${process.pid}.${tempSequence}`;
  const tempFile = `${file}.${suffix}.tmp`;
  const backupFile = `${file}.${suffix}.bak`;
  await io.writeFile(tempFile, content);
  let hasBackup = false;
  try {
    try {
      await io.rename(file, backupFile);
      hasBackup = true;
    } catch (error) {
      // info 旧文件不存在属于首次写入，可直接替换
      if (!isMissingFileError(error)) {
        throw error;
      }
    }
    await io.rename(tempFile, file);
  } catch (error) {
    if (hasBackup) {
      try {
        await io.rename(backupFile, file);
      } catch {
        // info 回滚失败保留备份文件，优先抛出原始错误
      }
    }
    throw error;
  } finally {
    await safeRemove(io, tempFile);
    if (hasBackup) {
      await safeRemove(io, backupFile);
    }
  }
}
