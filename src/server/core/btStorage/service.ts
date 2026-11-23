import { randomUUID } from 'node:crypto';
import { HttpError } from '../errors';
import { logWarn } from '../../logger';
import type { DirectoryPolicy } from '../types';
import { prepareStorageContext } from './preflight';
import { recoverStorageOperations } from './recovery';
import {
  runStorageOperation,
  type RunStorageOperationParams,
  type StorageUpdate,
} from './runner';
import type {
  BtStorageJournalRecord,
  BtStorageOperationSnapshot,
  BtTaskVerificationRecord,
  StartStorageInput,
  StartStorageResponse,
  StorageEngineClient,
  StorageJournal,
  StorageOperationDeps,
  StorageRunResult,
  StorageService,
  TaskVerificationStore,
} from './types';

/** 默认终态快照保留时长（10 分钟） */
const DEFAULT_RETENTION_MS = 10 * 60 * 1000;

/** 操作条目 */
interface OperationEntry {
  /** 操作快照 */
  snapshot: BtStorageOperationSnapshot;
  /** 取消控制器 */
  controller: AbortController;
  /** 终态清理定时器 */
  timer: ReturnType<typeof setTimeout> | null;
  /** 操作执行函数 */
  runner: (params: RunStorageOperationParams) => Promise<StorageRunResult>;
}

/** 存储服务选项 */
export interface CreateStorageServiceOptions {
  /** 引擎适配 */
  engine: StorageEngineClient;
  /** 种子存储 */
  torrentStore: {
    /** 按 info hash 读取种子字节 */
    findBytes(infoHash: string): Buffer | null;
  };
  /** 目录策略 */
  policy: DirectoryPolicy;
  /** journal */
  journal: StorageJournal;
  /** 校验结果存储，未提供时只在内存保留操作快照 */
  verificationStore?: TaskVerificationStore;
  /** 终态快照保留时长 */
  retentionMs?: number;
}

/**
 * 创建初始快照
 * @param record journal 记录
 * @returns 操作快照
 */
const toSnapshot = (
  record: BtStorageJournalRecord,
): BtStorageOperationSnapshot => ({
  id: record.id,
  taskId: record.taskId,
  mode: record.mode,
  phase: record.phase,
  state: record.state,
  checkedPieces: 0,
  totalPieces: 0,
  validPieces: 0,
  movedFiles: 0,
  totalFiles: 0,
  path: record.sourceRoot,
  createdAt: record.createdAt,
  updatedAt: record.updatedAt,
});

/**
 * 创建任务存储服务
 * @param options 服务选项
 * @returns 存储服务
 */
export const createStorageService = (
  options: CreateStorageServiceOptions,
): StorageService => {
  const retentionMs = options.retentionMs ?? DEFAULT_RETENTION_MS;
  const operations = new Map<string, OperationEntry>();
  const pendingTasks = new Set<string>();
  const deps: StorageOperationDeps = {
    engine: options.engine,
    torrentStore: options.torrentStore,
    journal: options.journal,
  };
  const verificationStore = options.verificationStore;
  let disposed = false;

  /**
   * 持久化重新校验结果
   * 只记录真正产生校验快照的 recheck 操作
   * @param snapshot 操作快照
   */
  const persistVerification = (
    snapshot: BtStorageOperationSnapshot,
  ): void => {
    if (!verificationStore || snapshot.mode !== 'recheck') {
      return;
    }
    const verification = snapshot.verification;
    if (!verification) {
      if (snapshot.state === 'success') {
        return;
      }
      verificationStore.save({
        gid: snapshot.taskId,
        state: snapshot.state === 'cancelled' ? 'cancelled' : 'error',
        complete: false,
        checkedPieces: 0,
        totalPieces: 0,
        validPieces: 0,
        missingFiles: [],
        invalidFiles: [],
        error: snapshot.error ?? '重新校验未完成',
        verifiedAt: Date.now(),
      });
      return;
    }
    const record: BtTaskVerificationRecord = {
      gid: snapshot.taskId,
      state:
        snapshot.state === 'success'
          ? 'success'
          : snapshot.state === 'cancelled'
            ? 'cancelled'
            : 'error',
      complete: verification.complete,
      checkedPieces: verification.checkedPieces,
      totalPieces: verification.totalPieces,
      validPieces: verification.validPieces,
      missingFiles: [...verification.missingFiles],
      invalidFiles: [...verification.invalidFiles],
      error: snapshot.error ?? '',
      verifiedAt: Date.now(),
    };
    try {
      verificationStore.save(record);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logWarn(`写入 BT 校验结果失败：${message}`);
    }
  };

  /**
   * 安排终态快照清理
   * @param entry 操作条目
   */
  const scheduleRetention = (entry: OperationEntry): void => {
    if (disposed) {
      return;
    }
    if (entry.timer) {
      clearTimeout(entry.timer);
    }
    const timer = setTimeout(() => {
      entry.timer = null;
      if (operations.get(entry.snapshot.id) === entry) {
        operations.delete(entry.snapshot.id);
      }
    }, retentionMs);
    timer.unref?.();
    entry.timer = timer;
  };

  /**
   * 执行操作并更新快照
   * @param entry 操作条目
   * @param recordId journal 记录标识
   */
  const execute = async (entry: OperationEntry, recordId: string): Promise<void> => {
    const update: StorageUpdate = (patch) => {
      if (operations.get(entry.snapshot.id) !== entry) {
        return;
      }
      Object.assign(entry.snapshot, patch);
      entry.snapshot.updatedAt = Date.now();
    };
    try {
      const result = await entry.runner({
        recordId,
        signal: entry.controller.signal,
        update,
      });
      entry.snapshot.state = 'success';
      entry.snapshot.phase = 'completed';
      entry.snapshot.path = result.path;
      if (result.newGid !== undefined) {
        entry.snapshot.newGid = result.newGid;
      }
      if (result.verification !== undefined) {
        entry.snapshot.verification = result.verification;
      }
      if (result.resumeFailed !== undefined) {
        entry.snapshot.resumeFailed = result.resumeFailed;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '存储操作失败';
      if (entry.controller.signal.aborted) {
        entry.snapshot.state = 'cancelled';
        entry.snapshot.phase = 'cancelled';
      } else {
        entry.snapshot.state = 'error';
        entry.snapshot.phase = 'failed';
        entry.snapshot.error = message;
      }
    } finally {
      entry.snapshot.updatedAt = Date.now();
      persistVerification(entry.snapshot);
      pendingTasks.delete(entry.snapshot.taskId);
      scheduleRetention(entry);
    }
  };

  /**
   * 查找任务运行中的操作
   * @param gid 任务 GID
   * @returns 是否存在
   */
  const hasRunning = (gid: string): boolean =>
    pendingTasks.has(gid) ||
    Array.from(operations.values()).some(
      (entry) =>
        entry.snapshot.taskId === gid && entry.snapshot.state === 'running',
    );

  return {
    async start(input: StartStorageInput): Promise<StartStorageResponse> {
      if (hasRunning(input.gid)) {
        throw new HttpError(
          409,
          'STORAGE_OPERATION_CONFLICT',
          '任务已有存储操作进行中',
        );
      }
      pendingTasks.add(input.gid);
      let context;
      try {
        context = await prepareStorageContext(
          {
            engine: options.engine,
            torrentStore: options.torrentStore,
            policy: options.policy,
          },
          input,
        );
      } catch (error) {
        pendingTasks.delete(input.gid);
        throw error;
      }

      const now = Date.now();
      const record: BtStorageJournalRecord = {
        id: randomUUID(),
        taskId: input.gid,
        mode: input.mode,
        infoHash: context.infoHash,
        oldStatus: context.task.status ?? '',
        sourceDir: context.plan.sourceDir,
        targetDir: context.plan.targetDir,
        sourceName: context.plan.sourceName,
        targetName: context.plan.targetName,
        sourceRoot: context.plan.sourceRoot,
        targetRoot: context.plan.targetRoot,
        files: context.plan.files.map((file) => ({
          relativePath: file.relativePath,
          source: file.source,
          target: file.target,
          selected: file.selected,
          padding: file.padding,
        })),
        taskOptions: context.taskOptions,
        phase: 'prepared',
        state: 'running',
        newGid: '',
        resume: context.resume,
        error: '',
        createdAt: now,
        updatedAt: now,
      };
      try {
        options.journal.create(record);
      } catch (error) {
        pendingTasks.delete(input.gid);
        throw error;
      }
      const snapshot = toSnapshot(record);
      snapshot.totalFiles = record.files.filter(
        (file) => file.selected && !file.padding,
      ).length;
      const entry: OperationEntry = {
        snapshot,
        controller: new AbortController(),
        timer: null,
        runner: (params) => runStorageOperation(deps, context, params),
      };
      operations.set(snapshot.id, entry);
      void execute(entry, record.id);
      return { operationId: snapshot.id, operation: { ...snapshot } };
    },

    get(gid, operationId) {
      const entry = operations.get(operationId);
      if (entry && entry.snapshot.taskId === gid) {
        return { ...entry.snapshot };
      }
      const record = options.journal.get(operationId);
      if (record && record.taskId === gid) {
        return toSnapshot(record);
      }
      return undefined;
    },

    getVerification(gid: string): BtTaskVerificationRecord | undefined {
      return verificationStore?.get(gid);
    },

    cancel(gid, operationId) {
      const entry = operations.get(operationId);
      if (entry && entry.snapshot.taskId === gid) {
        if (entry.snapshot.state !== 'running') {
          return false;
        }
        if (entry.snapshot.phase !== 'cancelling') {
          entry.snapshot.phase = 'cancelling';
          entry.snapshot.updatedAt = Date.now();
          entry.controller.abort();
        }
        return true;
      }
      const record = options.journal.get(operationId);
      if (record && record.taskId === gid && record.state === 'running') {
        options.journal.update(operationId, {
          phase: 'cancelled',
          state: 'cancelled',
          updatedAt: Date.now(),
        });
        options.journal.remove(operationId);
        return true;
      }
      return false;
    },

    async recoverInterrupted(): Promise<void> {
      await recoverStorageOperations({
        engine: options.engine,
        torrentStore: options.torrentStore,
        journal: options.journal,
      });
    },

    dispose(): void {
      disposed = true;
      for (const entry of operations.values()) {
        if (entry.timer) {
          clearTimeout(entry.timer);
          entry.timer = null;
        }
        if (entry.snapshot.state === 'running') {
          entry.controller.abort();
        }
      }
      operations.clear();
      pendingTasks.clear();
    },
  };
};
