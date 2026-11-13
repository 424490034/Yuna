import { randomUUID } from 'node:crypto';
import { aria2Logger } from '../../logger';
import type {
  BtStorageOperationSnapshot,
  BtStorageOperationUpdater,
  BtStorageRecoverer,
  BtStorageRunResult,
  BtStorageRunner,
  CancelBtStorageOperationResponse,
  StartBtStorageRequest,
  StartBtStorageResponse,
} from '../types/btStorage';

/** 默认终态快照保留时长（10 分钟） */
const DEFAULT_RETENTION_MS = 10 * 60 * 1000;

/** 内存操作条目 */
interface OperationEntry {
  /** 操作快照 */
  snapshot: BtStorageOperationSnapshot;
  /** 取消控制器 */
  controller: AbortController;
  /** 终态清理定时器 */
  timer: ReturnType<typeof setTimeout> | null;
}

/** 操作管理器构造参数 */
export interface Aria2StorageOperationManagerOptions {
  /** 存储操作执行器 */
  runner: BtStorageRunner;
  /** 中断恢复器 */
  recoverer?: BtStorageRecoverer;
  /** 终态快照保留时长 */
  retentionMs?: number;
}

/**
 * 判断错误是否为取消错误
 * @param error 错误对象
 * @returns 是否取消错误
 */
const isAbortError = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') {
    return false;
  }
  return (error as { name?: unknown }).name === 'AbortError';
};

/**
 * 提取错误信息
 * @param error 错误对象
 * @returns 错误信息
 */
const resolveErrorMessage = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'string') {
    return error;
  }
  return '存储操作失败';
};

/**
 * 释放定时器句柄
 * @param timer 定时器句柄
 */
const unrefTimer = (timer: ReturnType<typeof setTimeout>): void => {
  if (typeof timer === 'object' && timer !== null && 'unref' in timer) {
    (timer as { unref: () => void }).unref();
  }
};

/**
 * BT 存储操作管理器
 * 负责内存中的操作快照、取消控制与终态回收
 */
export default class Aria2StorageOperationManager {
  /** 存储操作执行器 */
  private readonly runner: BtStorageRunner;

  /** 中断恢复器 */
  private readonly recoverer?: BtStorageRecoverer;

  /** 终态快照保留时长 */
  private readonly retentionMs: number;

  /** 操作条目表 */
  private readonly operations = new Map<string, OperationEntry>();

  /** 恢复执行 Promise */
  private recoveryPromise: Promise<void> | null = null;

  /** 是否已释放 */
  private disposed = false;

  constructor(options: Aria2StorageOperationManagerOptions) {
    this.runner = options.runner;
    this.recoverer = options.recoverer;
    this.retentionMs = options.retentionMs ?? DEFAULT_RETENTION_MS;
  }

  /**
   * 启动存储操作
   * @param request 启动请求
   * @returns 操作标识
   */
  start(request: StartBtStorageRequest): StartBtStorageResponse {
    // 同一任务只允许一个进行中的操作
    const running = [...this.operations.values()].find(
      (entry) =>
        entry.snapshot.taskId === request.gid &&
        entry.snapshot.state === 'running',
    );
    if (running) {
      throw new Error('任务已有存储操作进行中');
    }

    const now = Date.now();
    const operationId = randomUUID();
    const snapshot: BtStorageOperationSnapshot = {
      id: operationId,
      taskId: request.gid,
      mode: request.mode,
      phase: 'prepared',
      state: 'running',
      checkedPieces: 0,
      totalPieces: 0,
      validPieces: 0,
      movedFiles: 0,
      totalFiles: 0,
      path: '',
      createdAt: now,
      updatedAt: now,
    };
    const entry: OperationEntry = {
      snapshot,
      controller: new AbortController(),
      timer: null,
    };
    this.operations.set(operationId, entry);
    void this.runOperation(entry, request);
    return { operationId };
  }

  /**
   * 查询操作快照
   * @param operationId 操作标识
   * @returns 操作快照
   */
  get(operationId: string): BtStorageOperationSnapshot | undefined {
    const entry = this.operations.get(operationId);
    return entry ? { ...entry.snapshot } : undefined;
  }

  /**
   * 取消存储操作
   * @param operationId 操作标识
   * @returns 取消结果
   */
  cancel(operationId: string): CancelBtStorageOperationResponse {
    const entry = this.operations.get(operationId);
    if (!entry || entry.snapshot.state !== 'running') {
      return { cancelled: false };
    }
    // 重复取消保持幂等
    if (entry.snapshot.phase === 'cancelling') {
      return { cancelled: true };
    }
    entry.snapshot.phase = 'cancelling';
    entry.snapshot.updatedAt = Date.now();
    entry.controller.abort();
    return { cancelled: true };
  }

  /**
   * 恢复中断的存储操作
   * 并发调用只会执行一次
   * @returns 恢复完成 Promise
   */
  recoverInterrupted(): Promise<void> {
    if (this.recoveryPromise) {
      return this.recoveryPromise;
    }
    if (!this.recoverer) {
      return Promise.resolve();
    }
    this.recoveryPromise = (async () => {
      try {
        await this.recoverer?.();
      } catch (err) {
        aria2Logger.warn(
          '[Yuna-Aria2] 恢复中断的存储操作失败:',
          resolveErrorMessage(err),
        );
      }
    })();
    return this.recoveryPromise;
  }

  /**
   * 释放管理器资源
   */
  dispose(): void {
    this.disposed = true;
    for (const entry of this.operations.values()) {
      if (entry.timer) {
        clearTimeout(entry.timer);
        entry.timer = null;
      }
      if (entry.snapshot.state === 'running') {
        entry.controller.abort();
      }
    }
    this.operations.clear();
  }

  /**
   * 执行存储操作并处理结果
   * @param entry 操作条目
   * @param request 启动请求
   */
  private async runOperation(
    entry: OperationEntry,
    request: StartBtStorageRequest,
  ): Promise<void> {
    // 合并执行器上报的进度更新
    const update: BtStorageOperationUpdater = (patch) => {
      if (!this.isActiveEntry(entry) || entry.snapshot.state !== 'running') {
        return;
      }
      Object.assign(entry.snapshot, patch);
      entry.snapshot.updatedAt = Date.now();
    };

    try {
      const result = await this.runner({
        request,
        signal: entry.controller.signal,
        update,
      });
      this.finishSuccess(entry, result);
    } catch (err) {
      this.finishFailure(entry, err);
    }
  }

  /**
   * 判断操作条目是否仍然有效
   * @param entry 操作条目
   * @returns 是否有效
   */
  private isActiveEntry(entry: OperationEntry): boolean {
    return this.operations.get(entry.snapshot.id) === entry;
  }

  /**
   * 处理执行成功
   * @param entry 操作条目
   * @param result 执行结果
   */
  private finishSuccess(
    entry: OperationEntry,
    result: BtStorageRunResult,
  ): void {
    if (!this.isActiveEntry(entry)) {
      return;
    }
    const { snapshot } = entry;
    snapshot.state = 'success';
    snapshot.phase = 'completed';
    snapshot.path = result.path;
    if (result.newGid !== undefined) {
      snapshot.newGid = result.newGid;
    }
    if (result.verification !== undefined) {
      snapshot.verification = result.verification;
    }
    if (result.resumeFailed !== undefined) {
      snapshot.resumeFailed = result.resumeFailed;
    }
    snapshot.updatedAt = Date.now();
    this.scheduleRetention(entry);
  }

  /**
   * 处理执行失败或取消
   * @param entry 操作条目
   * @param error 错误对象
   */
  private finishFailure(entry: OperationEntry, error: unknown): void {
    if (!this.isActiveEntry(entry)) {
      return;
    }
    const { snapshot } = entry;
    if (entry.controller.signal.aborted || isAbortError(error)) {
      snapshot.state = 'cancelled';
      snapshot.phase = 'cancelled';
    } else {
      snapshot.state = 'error';
      snapshot.phase = 'failed';
      snapshot.error = resolveErrorMessage(error);
    }
    snapshot.updatedAt = Date.now();
    this.scheduleRetention(entry);
  }

  /**
   * 安排终态快照清理
   * @param entry 操作条目
   */
  private scheduleRetention(entry: OperationEntry): void {
    if (this.disposed) {
      return;
    }
    if (entry.timer) {
      clearTimeout(entry.timer);
    }
    const timer = setTimeout(() => {
      entry.timer = null;
      if (this.operations.get(entry.snapshot.id) === entry) {
        this.operations.delete(entry.snapshot.id);
      }
    }, this.retentionMs);
    unrefTimer(timer);
    entry.timer = timer;
  }
}

/** 默认操作管理器实例 */
let defaultManager: Aria2StorageOperationManager | null = null;

/**
 * 初始化默认操作管理器
 * @param options 构造参数
 * @returns 操作管理器实例
 */
export const initAria2StorageOperationManager = (
  options: Aria2StorageOperationManagerOptions,
): Aria2StorageOperationManager => {
  defaultManager?.dispose();
  defaultManager = new Aria2StorageOperationManager(options);
  return defaultManager;
};

/**
 * 获取默认操作管理器
 * @returns 操作管理器实例
 */
export const getAria2StorageOperationManager =
  (): Aria2StorageOperationManager => {
    if (!defaultManager) {
      throw new Error('存储操作管理器未初始化');
    }
    return defaultManager;
  };

/**
 * 释放默认操作管理器
 */
export const disposeAria2StorageOperationManager = (): void => {
  defaultManager?.dispose();
  defaultManager = null;
};
