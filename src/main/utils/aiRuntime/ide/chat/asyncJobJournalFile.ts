/**
 * 后台任务日志的文件存储适配器（原子覆盖写）
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import type { AsyncJobJournalStorage } from './asyncJobJournalCore';

/**
 * 创建文件存储
 *
 * @param file 日志文件绝对路径
 * @returns 存储适配器
 */
export function createFileJournalStorage(file: string): AsyncJobJournalStorage {
  return {
    read: async () => {
      try {
        return await fs.readFile(file, 'utf-8');
      } catch {
        return null;
      }
    },
    write: async (text) => {
      await fs.mkdir(path.dirname(file), { recursive: true });
      // info 先写临时文件再改名，避免进程退出留下半截 JSON
      const temp = `${file}.tmp`;
      await fs.writeFile(temp, text, 'utf-8');
      await fs.rename(temp, file);
    },
  };
}
