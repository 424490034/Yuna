import { aria2Logger } from '../../logger';
import type { BtStorageRecoverer } from '../types/btStorage';
import type { BtStorageRunnerDeps } from './btStorageRunner';
import {
  removeBtStorageTask,
  restoreBtStorageTask,
  resumeBtStorageTask,
} from './btStorageEngine';
import { rollbackJournalFiles } from './btStorageFiles';

/** 判断任务是否存在 */
const taskExists = async (
  client: NonNullable<ReturnType<BtStorageRunnerDeps['getClient']>>,
  gid: string,
): Promise<boolean> => {
  try {
    const result = await client.fetchTaskItem({
      gid,
      keys: ['gid'],
    });
    return Boolean(result);
  } catch {
    return false;
  }
};

/**
 * 创建中断存储操作恢复器
 * @param deps 执行依赖
 * @returns 恢复器
 */
export const createBtStorageRecoverer = (
  deps: BtStorageRunnerDeps,
): BtStorageRecoverer => {
  return async () => {
    const client = deps.getClient();
    if (!client) {
      return;
    }
    const records = deps.journal.listRunning();
    for (const record of records) {
      try {
        if (record.newGid && (await taskExists(client, record.newGid))) {
          // 新任务已建立时保留新位置，清理旧任务结果
          try {
            await removeBtStorageTask(
              client,
              record.taskId,
              record.oldStatus,
            );
          } catch (err) {
            aria2Logger.warn(
              '[Aria2-BtStorage] 恢复时清理旧任务失败:',
              err instanceof Error ? err.message : String(err),
            );
            continue;
          }
          if (record.resume) {
            await resumeBtStorageTask(client, record.newGid);
          }
          deps.journal.remove(record.id);
          continue;
        }
        // 新任务未建立时回滚文件并保留原任务
        const rolledBack = await rollbackJournalFiles(record.files);
        if (!rolledBack) {
          continue;
        }
        const oldExists = await taskExists(client, record.taskId);
        if (!oldExists) {
          const torrent = deps.getTorrent(record.infoHash, [
            record.sourceDir,
          ]);
          if (!torrent) {
            continue;
          }
          const restored = await restoreBtStorageTask({
            client,
            torrent,
            record,
          });
          if (!restored) {
            continue;
          }
        }
        if (record.resume) {
          await resumeBtStorageTask(client, record.taskId);
        }
        deps.journal.remove(record.id);
      } catch (err) {
        aria2Logger.warn(
          '[Aria2-BtStorage] 恢复中断操作失败:',
          err instanceof Error ? err.message : String(err),
        );
      }
    }
    deps.journal.cleanup();
  };
};
