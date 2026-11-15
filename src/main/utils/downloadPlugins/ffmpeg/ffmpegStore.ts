import type { PluginFsStorage } from '../fsStorage/fsStorage';
import {
  cleanupPluginTemp,
  cleanupTaskArtifacts,
} from './ffmpegCleanup';
import type { FfmpegRunHandle } from './ffmpegRunner';
import {
  FfmpegError,
  type FfmpegOperationState,
  type FfmpegOperationStatus,
  type FfmpegProgress,
} from './ffmpegTypes';

/** 已结束操作保留时长（毫秒） */
const SETTLED_RETENTION_MS = 5 * 60_000;

/** 已结束操作保留上限 */
const MAX_SETTLED_OPERATIONS = 200;

/** 操作记录 */
export interface OperationRecord {
  id: string;
  pluginId: string;
  taskId?: string;
  outputPath: string;
  storage: PluginFsStorage;
  state: FfmpegOperationState;
  progress?: FfmpegProgress;
  error?: { code: string; message: string };
  startedAt: number;
  settledAt?: number;
  abortRequested: boolean;
  run?: FfmpegRunHandle;
  settled: Promise<void>;
  resolveSettled: () => void;
}

/** 操作登记表 */
export class FfmpegOperationStore {
  private readonly operations = new Map<string, OperationRecord>();
  private readonly taskPlugins = new Map<string, Set<string>>();
  private readonly activeByPlugin = new Map<string, number>();
  private readonly pluginLimit: number;
  private readonly globalLimit: number;
  private activeTotal = 0;

  /**
   * 创建操作登记表
   * @param pluginLimit 单插件并发上限
   * @param globalLimit 全局并发上限
   */
  constructor(pluginLimit: number, globalLimit: number) {
    this.pluginLimit = pluginLimit;
    this.globalLimit = globalLimit;
  }

  /** 登记任务与插件关系 */
  registerTask(taskId: string, pluginId: string): void {
    const plugins = this.taskPlugins.get(taskId) ?? new Set<string>();
    plugins.add(pluginId);
    this.taskPlugins.set(taskId, plugins);
  }

  /** 检查并发容量 */
  ensureCapacity(pluginId: string): void {
    if (this.activeTotal >= this.globalLimit) {
      throw new FfmpegError(
        'plugin.ffmpeg.too_many_operations',
        '全局 FFmpeg 操作并发已达上限',
      );
    }
    if ((this.activeByPlugin.get(pluginId) ?? 0) >= this.pluginLimit) {
      throw new FfmpegError(
        'plugin.ffmpeg.too_many_operations',
        '插件 FFmpeg 操作并发已达上限',
      );
    }
  }

  /** 占用并发额度 */
  reserve(pluginId: string): void {
    this.activeTotal += 1;
    this.activeByPlugin.set(
      pluginId,
      (this.activeByPlugin.get(pluginId) ?? 0) + 1,
    );
  }

  /** 释放并发额度 */
  release(pluginId: string): void {
    this.activeTotal = Math.max(0, this.activeTotal - 1);
    const next = Math.max(0, (this.activeByPlugin.get(pluginId) ?? 1) - 1);
    if (next === 0) {
      this.activeByPlugin.delete(pluginId);
    } else {
      this.activeByPlugin.set(pluginId, next);
    }
  }

  /** 创建并登记操作记录 */
  create(input: {
    id: string;
    pluginId: string;
    taskId?: string;
    outputPath: string;
    storage: PluginFsStorage;
  }): OperationRecord {
    let resolveSettled: () => void = () => undefined;
    const settled = new Promise<void>((resolve) => {
      resolveSettled = resolve;
    });
    const record: OperationRecord = {
      ...input,
      state: 'running',
      startedAt: Date.now(),
      abortRequested: false,
      settled,
      resolveSettled,
    };
    this.operations.set(record.id, record);
    this.prune();
    return record;
  }

  /** 读取操作状态 */
  status(pluginId: string, id: string): FfmpegOperationStatus {
    this.prune();
    const record = this.operations.get(id);
    if (!record || record.pluginId !== pluginId) {
      throw new FfmpegError('plugin.ffmpeg.operation_not_found', '操作不存在');
    }
    return {
      state: record.state,
      progress: record.progress ? { ...record.progress } : undefined,
      outputPath:
        record.state === 'completed' ? record.outputPath : undefined,
      error: record.error ? { ...record.error } : undefined,
    };
  }

  /** 终止操作 */
  abort(pluginId: string, id: string): boolean {
    const record = this.operations.get(id);
    if (!record || record.pluginId !== pluginId) {
      return false;
    }
    return this.abortRecord(record);
  }

  /** 终止单条操作 */
  abortRecord(record: OperationRecord): boolean {
    if (record.state !== 'running' || record.abortRequested) {
      return false;
    }
    record.abortRequested = true;
    record.run?.abort();
    return true;
  }

  /** 读取全部操作记录 */
  all(): OperationRecord[] {
    return [...this.operations.values()];
  }

  /** 结束任务关联操作并清理临时目录 */
  async finishTask(taskId: string, baseDir: string): Promise<void> {
    const records = this.all().filter((record) => record.taskId === taskId);
    records.forEach((record) => this.abortRecord(record));
    await Promise.all(records.map((record) => record.settled));
    const pluginIds = new Set([
      ...(this.taskPlugins.get(taskId) ?? []),
      ...records.map((record) => record.pluginId),
    ]);
    this.taskPlugins.delete(taskId);
    await cleanupTaskArtifacts(
      baseDir,
      taskId,
      [...pluginIds],
      records,
      this.all(),
    );
  }

  /** 结束插件全部操作并清理临时目录 */
  async disposePlugin(pluginId: string, baseDir: string): Promise<void> {
    const records = this.all().filter(
      (record) => record.pluginId === pluginId,
    );
    records.forEach((record) => this.abortRecord(record));
    await Promise.all(records.map((record) => record.settled));
    records.forEach((record) => this.operations.delete(record.id));
    await cleanupPluginTemp(baseDir, pluginId);
  }

  /** 清理已结束操作 */
  prune(): void {
    const now = Date.now();
    const settled = this.all()
      .filter((record) => record.settledAt !== undefined)
      .sort((left, right) => (left.settledAt ?? 0) - (right.settledAt ?? 0));
    settled.forEach((record) => {
      if (
        now - (record.settledAt ?? now) > SETTLED_RETENTION_MS ||
        this.operations.size > MAX_SETTLED_OPERATIONS
      ) {
        this.operations.delete(record.id);
      }
    });
  }

  /** 清空操作与并发状态 */
  clear(): void {
    this.operations.clear();
    this.taskPlugins.clear();
    this.activeByPlugin.clear();
    this.activeTotal = 0;
  }
}
