import { spawn as nodeSpawn } from 'node:child_process';
import type { spawn as spawnType } from 'node:child_process';
import { resolveFfmpegRuntime } from '../../node/ffmpegResolver';
import type { FfmpegRuntime } from '../../node/ffmpegResolver';
import type { PluginFsStorage } from '../fsStorage/fsStorage';
import {
  cleanupAllPluginTemps,
  cleanupAllPluginTempsSync,
  cleanupStalePluginTemps,
} from './ffmpegCleanup';
import type { FfmpegSessionContext } from './ffmpegContext';
import { detectFfmpeg, type FfmpegDetection } from './ffmpegDetect';
import {
  probeInput,
  startOperation,
  type FfmpegStartRequest,
} from './ffmpegOperation';
import { createFfmpegSession } from './ffmpegSession';
import { FfmpegOperationStore } from './ffmpegStore';
import {
  FfmpegError,
  type DownloadPluginFfmpegApi,
  type DownloadPluginFfmpegScope,
} from './ffmpegTypes';

/** 默认单插件并发数 */
const DEFAULT_PLUGIN_LIMIT = 1;

/** 默认全局并发数 */
const DEFAULT_GLOBAL_LIMIT = 2;

/** 检测缓存时长 */
const DETECTION_TTL_MS = 5000;

/** 管理参数 */
export interface PluginFfmpegManagerOptions {
  /** 插件数据根目录 */
  baseDir: string;
  /** 子进程创建函数 */
  spawnFn?: typeof spawnType;
  /** 运行时解析函数 */
  resolveRuntime?: () => FfmpegRuntime;
  /** 单插件并发上限 */
  pluginLimit?: number;
  /** 全局并发上限 */
  globalLimit?: number;
}

/** 插件 FFmpeg 管理器 */
export class PluginFfmpegManager {
  private readonly baseDir: string;
  private readonly spawnFn: typeof spawnType;
  private readonly resolveRuntime: () => FfmpegRuntime;
  private readonly store: FfmpegOperationStore;
  private readonly exitHandler: () => void;
  private detection: FfmpegDetection | null = null;
  private detectionAt = 0;
  private detectionTask: Promise<FfmpegDetection> | null = null;
  private disposed = false;

  /**
   * 创建管理器
   * @param options 管理参数
   */
  constructor(options: PluginFfmpegManagerOptions) {
    this.baseDir = options.baseDir;
    this.spawnFn = options.spawnFn ?? nodeSpawn;
    this.resolveRuntime = options.resolveRuntime ?? resolveFfmpegRuntime;
    this.store = new FfmpegOperationStore(
      options.pluginLimit ?? DEFAULT_PLUGIN_LIMIT,
      options.globalLimit ?? DEFAULT_GLOBAL_LIMIT,
    );
    this.exitHandler = () => {
      this.store.all().forEach((record) => record.run?.abort());
      cleanupAllPluginTempsSync(this.baseDir);
    };
    process.once('exit', this.exitHandler);
  }

  /**
   * 创建插件能力会话
   * @param options 会话参数
   * @returns FFmpeg 能力
   */
  createSession(options: {
    pluginId: string;
    storage: PluginFsStorage;
    storageRoot: string;
    scope: DownloadPluginFfmpegScope;
  }): DownloadPluginFfmpegApi {
    if (options.scope.taskId) {
      this.store.registerTask(options.scope.taskId, options.pluginId);
    }
    void this.ensureDetection().catch(() => undefined);
    const context: FfmpegSessionContext = {
      pluginId: options.pluginId,
      storage: options.storage,
      storageRoot: options.storageRoot,
      scope: options.scope,
    };
    return createFfmpegSession(context, {
      available: () => this.readAvailable(),
      version: () => this.detection?.version,
      probe: (session, input) =>
        probeInput(session, input, this.operationDeps()),
      start: (session, request) =>
        this.start(session, request),
      status: (pluginId, id) => this.store.status(pluginId, id),
      abort: (pluginId, id) => this.store.abort(pluginId, id),
    });
  }

  /**
   * 读取运行时信息
   * @returns 可用状态与版本
   */
  async info(): Promise<{ available: boolean; version?: string }> {
    const detection = await this.ensureDetection();
    return {
      available: detection.available,
      version: detection.version,
    };
  }

  /**
   * 读取当前可用状态
   * @returns 是否可用
   */
  private readAvailable(): boolean {
    if (this.detection) {
      return this.detection.available;
    }
    try {
      return Boolean(this.resolveRuntime().ffmpegPath);
    } catch {
      return false;
    }
  }

  /**
   * 检测并缓存运行时
   * @param force 是否强制刷新
   * @returns 检测结果
   */
  private async ensureDetection(force = false): Promise<FfmpegDetection> {
    if (
      !force &&
      this.detection !== null &&
      Date.now() - this.detectionAt < DETECTION_TTL_MS
    ) {
      return this.detection;
    }
    if (!this.detectionTask) {
      this.detectionTask = detectFfmpeg({
        spawnFn: this.spawnFn,
        resolveRuntime: this.resolveRuntime,
      })
        .then((detection) => {
          this.detection = detection;
          this.detectionAt = Date.now();
          return detection;
        })
        .finally(() => {
          this.detectionTask = null;
        });
    }
    return this.detectionTask;
  }

  /**
   * 读取可执行二进制
   * @returns 二进制路径
   */
  private async requireBinary(): Promise<string> {
    const detection = await this.ensureDetection();
    if (!detection.available || !detection.binaryPath) {
      throw new FfmpegError(
        'plugin.capability.unavailable',
        'FFmpeg 不可用',
      );
    }
    return detection.binaryPath;
  }

  /**
   * 构造操作依赖
   * @returns 操作依赖
   */
  private operationDeps() {
    return {
      spawnFn: this.spawnFn,
      store: this.store,
      requireBinary: () => this.requireBinary(),
    };
  }

  /**
   * 启动操作
   * @param context 会话上下文
   * @param request 启动请求
   * @returns 操作标识
   */
  private start(
    context: FfmpegSessionContext,
    request: FfmpegStartRequest,
  ) {
    if (this.disposed) {
      throw new FfmpegError('plugin.capability.unavailable', 'FFmpeg 已释放');
    }
    return startOperation(context, request, this.operationDeps());
  }

  /**
   * 结束任务关联操作并清理临时目录
   * @param taskId 任务标识
   */
  finishTask(taskId: string): Promise<void> {
    return this.store.finishTask(taskId, this.baseDir);
  }

  /**
   * 结束插件全部操作并清理临时目录
   * @param pluginId 插件标识
   */
  disposePlugin(pluginId: string): Promise<void> {
    return this.store.disposePlugin(pluginId, this.baseDir);
  }

  /** 清理过期临时目录 */
  async cleanupStale(): Promise<void> {
    await cleanupStalePluginTemps(this.baseDir);
  }

  /** 释放管理器 */
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    process.removeListener('exit', this.exitHandler);
    this.store.all().forEach((record) => {
      record.abortRequested = true;
      record.run?.abort();
    });
    this.store.clear();
    void cleanupAllPluginTemps(this.baseDir);
  }
}
