import { logWarn } from '../../logger';
import { isMissingTaskError, removeTaskAnyState } from './engine';
import { rollbackJournalFiles } from './files';
import { buildRestoreOptions } from './options';
import type { StorageEngineClient, StorageJournal } from './types';

/** 恢复依赖 */
export interface RecoverStorageDeps {
  /** 引擎适配 */
  engine: StorageEngineClient;
  /** 种子存储 */
  torrentStore: {
    /** 按 info hash 读取种子字节 */
    findBytes(infoHash: string): Buffer | null;
  };
  /** journal */
  journal: StorageJournal;
}

/**
 * 判断任务是否存在
 * 仅在引擎明确返回不存在时视为缺失，其他错误继续抛出以保留 journal
 * @param engine 引擎适配
 * @param gid 任务 GID
 * @returns 是否存在
 */
const taskExists = async (
  engine: StorageEngineClient,
  gid: string,
): Promise<boolean> => {
  try {
    const task = await engine.getTask(gid, ['gid']);
    return Boolean(task?.gid);
  } catch (error) {
    if (isMissingTaskError(error)) {
      return false;
    }
    throw error;
  }
};

/**
 * 恢复启动前中断的存储操作
 * 新任务已生效时保留新任务，否则回滚文件并按需重建原任务
 * @param deps 恢复依赖
 */
export const recoverStorageOperations = async (
  deps: RecoverStorageDeps,
): Promise<void> => {
  for (const record of deps.journal.listRunning()) {
    try {
      if (record.newGid && (await taskExists(deps.engine, record.newGid))) {
        if (await taskExists(deps.engine, record.taskId)) {
          await removeTaskAnyState(deps.engine, record.taskId, record.oldStatus);
        }
        if (record.resume) {
          await deps.engine.resume(record.newGid).catch(() => undefined);
        }
        deps.journal.remove(record.id);
        continue;
      }

      const rolledBack = await rollbackJournalFiles(record.files);
      if (!rolledBack) {
        continue;
      }
      if (!(await taskExists(deps.engine, record.taskId))) {
        const torrent = deps.torrentStore.findBytes(record.infoHash);
        if (!torrent) {
          continue;
        }
        await deps.engine.addTorrent(
          torrent.toString('base64'),
          buildRestoreOptions(record),
        );
      }
      if (record.resume) {
        await deps.engine.resume(record.taskId).catch(() => undefined);
      }
      deps.journal.remove(record.id);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logWarn(`恢复中断的存储操作失败：${message}`);
    }
  }
  deps.journal.cleanup();
};
