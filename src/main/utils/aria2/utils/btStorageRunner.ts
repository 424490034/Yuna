import { randomUUID } from 'node:crypto';
import { aria2Logger } from '../../logger';
import type { BtStorageJournalRecord } from '../types/btStorage';
import type {
  BtStorageRunner,
  BtStorageRunParams,
  BtStorageVerification,
} from '../types/btStorage';
import type Aria2StorageJournal from '../storage/Aria2StorageJournal';
import {
  assertNoBtStorageConflict,
  buildBtStorageRebindOptions,
  readBtStorageOptions,
  readBtStorageTask,
  removeBtStorageTask,
  resumeBtStorageTask,
  waitForBtStorageTaskIdle,
  waitForBtStorageTaskVerified,
} from './btStorageEngine';
import type { BtStorageEngineClient } from './btStorageEngine';
import {
  assertStorageTarget,
  cleanupMovedSource,
  moveBtStorageFiles,
  resolveStorageDirectory,
  rollbackBtStorageFiles,
} from './btStorageFiles';
import {
  buildBtStoragePlan,
  isBtStorageStatusAllowed,
} from './btStoragePlan';
import { parseTorrentDetail } from './btTorrent';
import { verifyBtFiles } from './btVerifier';

/** 存储执行器依赖 */
export interface BtStorageRunnerDeps {
  /** 获取引擎客户端 */
  getClient: () => BtStorageEngineClient | undefined;
  /** 读取种子字节 */
  getTorrent: (infoHash: string, dirs: string[]) => Buffer | null;
  /** 存储 journal */
  journal: Aria2StorageJournal;
}

/** 检查取消信号 */
const throwIfAborted = (signal: AbortSignal): void => {
  if (!signal.aborted) {
    return;
  }
  const reason: unknown = signal.reason;
  throw reason instanceof Error ? reason : new Error('操作已取消');
};

/** 选中文件序号 */
interface SelectedFileResult {
  /** 0 基文件序号 */
  indices?: number[];
  /** 是否全部选中 */
  all: boolean;
}

/** 提取选中文件序号 */
const resolveSelectedFiles = (
  files: Array<{ selected?: string | boolean }>,
): SelectedFileResult => {
  const hasFlag = files.some((file) => file.selected !== undefined);
  if (!hasFlag) {
    return { all: true };
  }
  const indices = files
    .map((file, index) => ({ file, index }))
    .filter(({ file }) => {
      if (typeof file.selected === 'boolean') {
        return file.selected;
      }
      return String(file.selected).trim().toLowerCase() !== 'false';
    })
    .map(({ index }) => index);
  if (indices.length === 0) {
    throw new Error('任务没有选中的文件');
  }
  return { indices, all: indices.length === files.length };
};

/** 格式化校验失败信息 */
const formatVerificationError = (
  verification: BtStorageVerification,
): string => {
  const missing = verification.missingFiles.length;
  const invalid = verification.invalidFiles.length;
  return `文件校验未通过：缺失 ${missing} 个，损坏 ${invalid} 个`;
};

/** 判断任务是否 BT 任务 */
const isBtTask = (infoHash: string | undefined, bittorrent: unknown): boolean =>
  Boolean(infoHash || bittorrent);

/** 创建存储 journal 记录 */
const createJournalRecord = (params: {
  /** 操作标识 */
  id: string;
  /** 操作请求 */
  request: BtStorageRunParams['request'];
  /** 任务信息 */
  task: Awaited<ReturnType<typeof readBtStorageTask>>;
  /** 存储计划 */
  plan: ReturnType<typeof buildBtStoragePlan>;
  /** 原任务选项 */
  taskOptions: Record<string, string>;
  /** 是否恢复任务 */
  resume: boolean;
  /** info hash */
  infoHash: string;
}): BtStorageJournalRecord => {
  const now = Date.now();
  const { plan, task } = params;
  return {
    id: params.id,
    taskId: params.request.gid,
    mode: params.request.mode,
    infoHash: params.infoHash,
    oldStatus: task.status,
    sourceDir: plan.sourceDir,
    targetDir: plan.targetDir,
    sourceName: plan.sourceName,
    targetName: plan.targetName,
    sourceRoot: plan.sourceRoot,
    targetRoot: plan.targetRoot,
    files: plan.files.map((file) => ({
      relativePath: file.relativePath,
      source: file.source,
      target: file.target,
      selected: file.selected,
      padding: file.padding,
    })),
    taskOptions: params.taskOptions,
    phase: 'prepared',
    state: 'running',
    newGid: '',
    resume: params.resume,
    error: '',
    createdAt: now,
    updatedAt: now,
  };
};

/** 移除新任务 */
const removeNewTask = async (
  client: BtStorageEngineClient,
  gid: string,
): Promise<boolean> => {
  try {
    await client.removeTask({ gid });
  } catch {
    try {
      await client.forceRemoveTask({ gid });
    } catch {
      return false;
    }
  }
  try {
    await client.removeTaskResult(gid);
  } catch {
    // 结果已被清理时忽略
  }
  return true;
};

/** 恢复暂停的原任务 */
const restorePausedTask = async (
  client: BtStorageEngineClient,
  gid: string,
  shouldResume: boolean,
): Promise<boolean> => {
  if (!shouldResume) {
    return true;
  }
  return resumeBtStorageTask(client, gid);
};

/**
 * 创建 BT 存储操作执行器
 * @param deps 执行依赖
 * @returns 执行器
 */
export const createBtStorageRunner = (
  deps: BtStorageRunnerDeps,
): BtStorageRunner => {
  return async ({ request, signal, update }) => {
    const client = deps.getClient();
    if (!client) {
      throw new Error('Aria2 引擎客户端未初始化');
    }
    throwIfAborted(signal);
    const task = await readBtStorageTask(client, request.gid);
    if (!isBtTask(task.infoHash, task.bittorrent)) {
      throw new Error('任务不是 BT 任务');
    }
    const infoHash = task.infoHash ?? '';
    if (!infoHash) {
      throw new Error('任务缺少 info hash');
    }
    const completedLength = Number(task.completedLength ?? 0);
    const totalLength = Number(task.totalLength ?? 0);
    if (
      !isBtStorageStatusAllowed({
        status: task.status,
        completedLength,
        totalLength,
      })
    ) {
      throw new Error('当前任务状态不支持存储操作');
    }
    const torrent = deps.getTorrent(infoHash, [task.dir]);
    if (!torrent) {
      throw new Error('缺少种子元数据，无法变更存储位置');
    }
    const detail = parseTorrentDetail(torrent);
    if (detail.infoHash.toLowerCase() !== infoHash.toLowerCase()) {
      throw new Error('种子元数据与任务不匹配');
    }
    const taskOptions = await readBtStorageOptions(client, request.gid);
    const selected = resolveSelectedFiles(task.files);
    const targetDir =
      request.mode === 'recheck'
        ? undefined
        : await resolveStorageDirectory(
            request.directory,
            request.mode === 'move',
          );
    const plan = buildBtStoragePlan({
      torrent,
      taskDir: task.dir,
      taskFiles: task.files,
      status: task.status,
      completedLength,
      totalLength,
      mode: request.mode,
      targetDir,
      targetName: request.name?.trim() || undefined,
    });
    plan.taskOptions = taskOptions;
    if (request.mode !== 'recheck') {
      await assertStorageTarget({
        plan,
        allowExisting: request.mode === 'locate',
      });
      await assertNoBtStorageConflict({
        client,
        gid: request.gid,
        plan,
        infoHash,
      });
    }
    const shouldResume =
      request.resume ??
      (task.status === 'active' || task.status === 'waiting');
    const record = createJournalRecord({
      id: randomUUID(),
      request,
      task,
      plan,
      taskOptions,
      resume: shouldResume,
      infoHash,
    });
    deps.journal.create(record);
    const journalUpdate = (
      patch: Partial<
        Pick<
          BtStorageJournalRecord,
          'phase' | 'state' | 'newGid' | 'verification' | 'error'
        >
      >,
    ) => {
      deps.journal.update(record.id, {
        ...patch,
        updatedAt: Date.now(),
      });
    };
    let paused = false;
    let moved = false;
    let newGid = '';
    try {
      if (task.status === 'active') {
        await client.forcePauseTask({ gid: request.gid });
        await waitForBtStorageTaskIdle(client, request.gid);
        paused = true;
      }
      update({ phase: 'checking', path: plan.sourceRoot });
      journalUpdate({ phase: 'checking' });
      const verification = await verifyBtFiles({
        torrent,
        payloadRoot:
          request.mode === 'locate' ? plan.targetRoot : plan.sourceRoot,
        selectedFiles: selected.all ? undefined : selected.indices,
        signal,
        onProgress: (checkedPieces, totalPieces) => {
          update({
            checkedPieces,
            totalPieces,
            path: plan.sourceRoot,
          });
        },
      });
      update({
        verification,
        checkedPieces: verification.checkedPieces,
        totalPieces: verification.totalPieces,
        validPieces: verification.validPieces,
      });
      journalUpdate({ verification });
      if (!verification.complete) {
        throw new Error(formatVerificationError(verification));
      }
      throwIfAborted(signal);
      if (request.mode === 'move') {
        const movable = plan.files.filter(
          (file) => file.selected && !file.padding,
        );
        update({
          phase: 'moving',
          movedFiles: 0,
          totalFiles: movable.length,
        });
        journalUpdate({ phase: 'moving' });
        await moveBtStorageFiles({
          plan,
          signal,
          onProgress: (movedFiles, totalFiles) => {
            update({ movedFiles, totalFiles });
          },
        });
        moved = true;
      }
      const selectedBytes = plan.files
        .filter((file) => file.selected && !file.padding)
        .reduce((sum, file) => sum + file.length, 0);
      if (request.mode !== 'recheck') {
        throwIfAborted(signal);
        update({ phase: 'rebinding' });
        journalUpdate({ phase: 'rebinding' });
        newGid = await client.addTorrent({
          torrent: torrent.toString('base64'),
          options: buildBtStorageRebindOptions({
            plan,
            taskOptions,
            pause: false,
          }),
        });
        update({ newGid });
        journalUpdate({ newGid, phase: 'rebinding' });
        await waitForBtStorageTaskVerified({
          client,
          gid: newGid,
          expectedLength: selectedBytes,
          signal,
        });
        try {
          await removeBtStorageTask(client, request.gid, task.status);
        } catch (err) {
          const cleaned = await removeNewTask(client, newGid);
          if (cleaned) {
            newGid = '';
            if (moved) {
              await rollbackBtStorageFiles(plan);
              moved = false;
            }
            await restorePausedTask(client, request.gid, shouldResume);
          }
          throw err;
        }
        if (request.mode === 'move') {
          await cleanupMovedSource(plan);
        }
        update({ phase: 'resuming' });
        journalUpdate({ phase: 'resuming' });
        let resumeFailed = false;
        if (!shouldResume) {
          try {
            await client.forcePauseTask({ gid: newGid });
          } catch {
            resumeFailed = true;
            update({ resumeFailed: true });
          }
        }
        journalUpdate({
          phase: 'completed',
          state: 'success',
          newGid,
          verification,
        });
        deps.journal.remove(record.id);
        return {
          path: plan.targetRoot,
          newGid,
          verification,
          resumeFailed: resumeFailed ? true : undefined,
        };
      }
      // 重新校验：按需恢复任务或重建做种任务
      let resumedGid = '';
      let resumeFailed = false;
      if (shouldResume) {
        if (task.status === 'active' || task.status === 'paused') {
          resumeFailed = !(await resumeBtStorageTask(client, request.gid));
        } else {
          resumedGid = await client.addTorrent({
            torrent: torrent.toString('base64'),
            options: buildBtStorageRebindOptions({
              plan,
              taskOptions,
              pause: false,
            }),
          });
          await waitForBtStorageTaskVerified({
            client,
            gid: resumedGid,
            expectedLength: selectedBytes,
            signal,
          });
          try {
            await removeBtStorageTask(client, request.gid, task.status);
          } catch (err) {
            const cleaned = await removeNewTask(client, resumedGid);
            if (!cleaned) {
              newGid = resumedGid;
            }
            throw err;
          }
        }
        if (resumeFailed) {
          update({ resumeFailed: true });
        }
      }
      journalUpdate({
        phase: 'completed',
        state: 'success',
        newGid: resumedGid,
        verification,
      });
      deps.journal.remove(record.id);
      return {
        path: plan.sourceRoot,
        newGid: resumedGid || undefined,
        verification,
        resumeFailed: resumeFailed || undefined,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : '存储操作失败';
      let safe = true;
      if (newGid) {
        safe = await removeNewTask(client, newGid);
      }
      if (safe && moved) {
        safe = await rollbackBtStorageFiles(plan);
        moved = false;
        if (!safe) {
          aria2Logger.warn('[Aria2-BtStorage] 回滚文件失败');
        }
      }
      if (paused && safe) {
        await restorePausedTask(client, request.gid, shouldResume);
      }
      journalUpdate({
        phase: 'failed',
        state: safe ? 'error' : 'running',
        error: message,
      });
      if (safe) {
        deps.journal.remove(record.id);
      }
      throw err;
    }
  };
};

