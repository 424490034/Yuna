import { verifyBtFiles } from '../../../main/utils/aria2/utils/btVerifier';
import type { StorageContext } from './preflight';
import {
  cleanupMovedSource,
  moveStorageFiles,
  rollbackStorageFiles,
} from './files';
import {
  buildRebindOptions,
  selectedBytes,
  selectedFileIndexes,
} from './options';
import {
  removeTaskAnyState,
  waitForTaskIdle,
  waitForTaskVerified,
} from './engine';
import {
  formatVerificationError,
  removeNewTask,
  restorePausedTask,
  throwIfAborted,
} from './runnerSupport';
import type {
  BtStorageVerification,
  StorageJournalPatch,
  StorageOperationDeps,
  StorageRunResult,
} from './types';

/** 存储操作更新函数 */
export type StorageUpdate = (
  patch: Partial<{
    /** 当前阶段路径 */
    path: string;
    /** 新任务 GID */
    newGid: string;
    /** 已校验分片 */
    checkedPieces: number;
    /** 总分片 */
    totalPieces: number;
    /** 有效分片 */
    validPieces: number;
    /** 已搬移文件 */
    movedFiles: number;
    /** 总文件数 */
    totalFiles: number;
    /** 校验结果 */
    verification: BtStorageVerification;
    /** 恢复失败 */
    resumeFailed: boolean;
  }>,
) => void;

/** 执行参数 */
export interface RunStorageOperationParams {
  /** journal 记录标识 */
  recordId: string;
  /** 取消信号 */
  signal: AbortSignal;
  /** 快照更新函数 */
  update: StorageUpdate;
}

/**
 * 执行存储操作
 * @param deps 依赖
 * @param context 预检上下文
 * @param params 执行参数
 * @returns 执行结果
 */
export const runStorageOperation = async (
  deps: StorageOperationDeps,
  context: StorageContext,
  params: RunStorageOperationParams,
): Promise<StorageRunResult> => {
  const { plan, task, mode } = context;
  const selected = selectedFileIndexes(plan);
  const bytes = selectedBytes(plan);
  let paused = false;
  let moved = false;
  let newGid = '';

  /** 更新 journal */
  const journalUpdate = (patch: StorageJournalPatch): void => {
    deps.journal.update(params.recordId, { ...patch, updatedAt: Date.now() });
  };

  try {
    if (task.status === 'active') {
      await deps.engine.pause(context.gid);
      await waitForTaskIdle(deps.engine, context.gid, params.signal);
      paused = true;
    }
    params.update({ path: plan.sourceRoot });
    journalUpdate({ phase: 'checking' });
    const verification = await verifyBtFiles({
      torrent: context.torrent,
      payloadRoot: mode === 'locate' ? plan.targetRoot : plan.sourceRoot,
      selectedFiles: selected,
      signal: params.signal,
      onProgress: (checkedPieces, totalPieces) => {
        params.update({ checkedPieces, totalPieces });
      },
    });
    params.update({
      verification,
      checkedPieces: verification.checkedPieces,
      totalPieces: verification.totalPieces,
      validPieces: verification.validPieces,
    });
    journalUpdate({ verification });
    if (!verification.complete) {
      throw new Error(formatVerificationError(verification));
    }
    throwIfAborted(params.signal);

    if (mode === 'move') {
      params.update({
        movedFiles: 0,
        totalFiles: plan.files.filter((file) => file.selected && !file.padding)
          .length,
      });
      journalUpdate({ phase: 'moving' });
      await moveStorageFiles({
        plan,
        signal: params.signal,
        onProgress: (movedFiles, totalFiles) => {
          params.update({ movedFiles, totalFiles });
        },
      });
      moved = true;
    }

    if (mode !== 'recheck') {
      throwIfAborted(params.signal);
      journalUpdate({ phase: 'rebinding' });
      newGid = await deps.engine.addTorrent(
        context.torrent.toString('base64'),
        buildRebindOptions(plan, context.taskOptions),
      );
      params.update({ newGid });
      journalUpdate({ phase: 'rebinding', newGid });
      await waitForTaskVerified({
        engine: deps.engine,
        gid: newGid,
        expectedLength: bytes,
        signal: params.signal,
      });
      try {
        await removeTaskAnyState(deps.engine, context.gid, task.status ?? '');
      } catch (error) {
        const cleaned = await removeNewTask(deps, newGid);
        if (cleaned) {
          newGid = '';
          if (moved) {
            await rollbackStorageFiles(plan);
            moved = false;
          }
          await restorePausedTask(deps, context.gid, context.resume);
        }
        throw error;
      }
      if (mode === 'move') {
        await cleanupMovedSource(plan);
      }
      journalUpdate({ phase: 'resuming' });
      let resumeFailed = false;
      if (!context.resume) {
        try {
          await deps.engine.pause(newGid);
        } catch {
          resumeFailed = true;
          params.update({ resumeFailed: true });
        }
      }
      journalUpdate({
        phase: 'completed',
        state: 'success',
        newGid,
        verification,
      });
      deps.journal.remove(params.recordId);
      return {
        path: plan.targetRoot,
        newGid,
        verification,
        ...(resumeFailed ? { resumeFailed: true } : {}),
      };
    }

    let resumedGid = '';
    let resumeFailed = false;
    if (context.resume) {
      if (task.status === 'active' || task.status === 'paused') {
        resumeFailed = !(await restorePausedTask(deps, context.gid, true));
      } else {
        resumedGid = await deps.engine.addTorrent(
          context.torrent.toString('base64'),
          buildRebindOptions(plan, context.taskOptions),
        );
        await waitForTaskVerified({
          engine: deps.engine,
          gid: resumedGid,
          expectedLength: bytes,
          signal: params.signal,
        });
        try {
          await removeTaskAnyState(deps.engine, context.gid, task.status ?? '');
        } catch (error) {
          const cleaned = await removeNewTask(deps, resumedGid);
          if (!cleaned) {
            newGid = resumedGid;
          }
          throw error;
        }
      }
      if (resumeFailed) {
        params.update({ resumeFailed: true });
      }
    }
    journalUpdate({
      phase: 'completed',
      state: 'success',
      newGid: resumedGid,
      verification,
    });
    deps.journal.remove(params.recordId);
    return {
      path: plan.sourceRoot,
      ...(resumedGid ? { newGid: resumedGid } : {}),
      verification,
      ...(resumeFailed ? { resumeFailed: true } : {}),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : '存储操作失败';
    let safe = true;
    if (newGid) {
      safe = await removeNewTask(deps, newGid);
    }
    if (safe && moved) {
      safe = await rollbackStorageFiles(plan);
      moved = false;
    }
    if (paused && safe) {
      await restorePausedTask(deps, context.gid, context.resume);
    }
    journalUpdate({
      phase: 'failed',
      state: safe ? 'error' : 'running',
      error: message,
    });
    if (safe) {
      deps.journal.remove(params.recordId);
    }
    throw error;
  }
};
