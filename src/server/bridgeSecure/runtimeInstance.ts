// 桥运行时的持久化实例标识

import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * 读取或创建持久化实例标识
 * @param directory 桥数据目录
 * @returns 实例标识
 */
export const loadInstanceId = async (directory: string): Promise<string> => {
  await mkdir(directory, { recursive: true });
  const filePath = join(directory, 'instance-id');
  try {
    const existing = (await readFile(filePath, 'utf8')).trim();
    if (/^[A-Za-z0-9_-]{8,128}$/.test(existing)) {
      return existing;
    }
  } catch {
    // 首次启动或文件不可读时重新生成
  }
  const created = randomUUID();
  await writeFile(filePath, created, { encoding: 'utf8', mode: 0o600 });
  return created;
};
