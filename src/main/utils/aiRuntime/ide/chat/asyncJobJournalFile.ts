/**
 * 后台任务日志的文件存储适配器（原子覆盖写）
 */

import * as fs from 'node:fs/promises';

import { writeFileAtomically } from '../../core/atomicFile';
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
      // info 跨平台原子替换，避免进程退出留下半截 JSON
      await writeFileAtomically(file, text, { mode: 0o600 });
    },
  };
}
