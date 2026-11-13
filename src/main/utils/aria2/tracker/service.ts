import type { Aria2TrackerSyncState } from '../types/monitor';
import { createDefaultTrackerState } from './constants';
import { buildLegacySyncState } from './legacy';
import {
  saveTrackerBlacklist,
  saveTrackerSources,
  updateTrackerSettings,
} from './mutations';
import { runTrackerSync } from './pipeline';
import type { TrackerPipelineHost, TrackerServiceDeps } from './pipelineHost';
import { runTrackerProbe, runTrackerRefresh } from './probeRunner';
import { readTrackerList } from './queries';
import {
  applyStateToEngine,
  pruneState,
  reselectState,
} from './runtimeOps';
import { TrackerStateStore } from './stateStore';
import type {
  TrackerListResponse,
  TrackerSettings,
  TrackerSourceKind,
  TrackerState,
  TrackerSyncPhase,
} from './types';

export type { TrackerServiceDeps } from './pipelineHost';

/**
 * Tracker 全量服务
 * 负责来源同步、健康探测、选择、持久化与引擎应用
 */
export class TrackerService implements TrackerPipelineHost {
  /** 服务依赖 */
  readonly deps: TrackerServiceDeps;
  /** 持久化状态 */
  state: TrackerState;
  /** 路由标识 */
  routeKey: string | undefined;
  /** 当前阶段 */
  phase: TrackerSyncPhase = 'idle';
  /** 当前错误 */
  error = '';
  /** 状态存储 */
  private readonly store: TrackerStateStore;
  /** 单飞同步 */
  private inFlight: Promise<TrackerListResponse> | null = null;
  /** 初始化单飞 */
  private initPromise: Promise<void> | null = null;
  /** 是否已初始化 */
  private initialized = false;
  constructor(deps: TrackerServiceDeps) {
    this.deps = deps;
    this.store = new TrackerStateStore(deps.getStateFilePath());
    this.state = createDefaultTrackerState();
  }

  /**
   * 初始化并加载持久化状态
   * @returns 初始化完成
   */
  init(): Promise<void> {
    if (this.initPromise) {
      return this.initPromise;
    }
    this.initPromise = (async () => {
      this.state = await this.store.load();
      this.reselect();
      this.initialized = true;
      this.report();
    })();
    return this.initPromise;
  }

  /** 确保已完成初始化 */
  private async ensureInit(): Promise<void> {
    if (!this.initialized) {
      await this.init();
    }
  }

  /**
   * 获取配置
   * @returns Tracker 配置
   */
  getSettings(): TrackerSettings {
    return this.deps.loadSettings();
  }

  /**
   * 获取列表响应
   * @returns 列表响应
   */
  async getList(): Promise<TrackerListResponse> {
    await this.ensureInit();
    return readTrackerList(this);
  }

  /**
   * 获取旧版同步状态
   * @param settings 配置
   * @returns 旧版同步状态
   */
  getLegacySyncState(settings = this.getSettings()): Aria2TrackerSyncState {
    return buildLegacySyncState(this.state, settings, this.phase, this.error);
  }

  /**
   * 保存来源 URL 列表
   * @param urls 来源 URL
   * @param kind 来源种类
   * @returns 列表响应
   */
  async saveSources(
    urls: string[],
    kind: TrackerSourceKind = 'tracker',
  ): Promise<TrackerListResponse> {
    await this.ensureInit();
    return saveTrackerSources(this, urls, kind);
  }

  /**
   * 保存手动黑名单
   * @param trackers 黑名单 Tracker
   * @returns 列表响应
   */
  async saveBlacklist(trackers: string[]): Promise<TrackerListResponse> {
    await this.ensureInit();
    return saveTrackerBlacklist(this, trackers);
  }

  /**
   * 更新配置
   * @param patch 配置补丁
   * @param sync 是否立即同步
   * @returns 列表响应
   */
  async updateSettings(
    patch: Partial<TrackerSettings>,
    sync = false,
  ): Promise<TrackerListResponse> {
    await this.ensureInit();
    return updateTrackerSettings(this, patch, sync);
  }

  /**
   * 执行同步
   * @param trigger 触发方式
   * @returns 列表响应
   */
  async sync(
    trigger: 'manual' | 'scheduled' | 'retry' = 'manual',
  ): Promise<TrackerListResponse> {
    await this.ensureInit();
    if (this.inFlight) {
      return this.inFlight;
    }
    this.inFlight = runTrackerSync(this, trigger).finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  /**
   * 仅重试失败来源
   * @returns 列表响应
   */
  retrySources(): Promise<TrackerListResponse> {
    return this.sync('retry');
  }

  /**
   * 探测指定 Tracker
   * @param trackers Tracker 列表
   * @returns 探测结果
   */
  async probe(trackers?: string[]) {
    await this.ensureInit();
    return runTrackerProbe(this, trackers);
  }

  /**
   * 刷新探测与选择
   * @returns 列表响应
   */
  async refresh(): Promise<TrackerListResponse> {
    await this.ensureInit();
    return runTrackerRefresh(this);
  }

  /**
   * 引擎恢复后重推待应用状态
   * @returns 应用完成
   */
  async applyPendingEngine(): Promise<void> {
    await this.ensureInit();
    const settings = this.getSettings();
    await this.applyEngine(settings);
  }

  /**
   * 重新选择 Tracker
   * @param settings 配置
   */
  reselect(settings = this.getSettings()): void {
    reselectState(this, settings);
  }

  /**
   * 清理过期快照与健康记录
   * @param settings 配置
   */
  prune(settings: TrackerSettings): void {
    pruneState(this, settings);
  }

  /**
   * 应用 Tracker 到引擎
   * @param settings 配置
   * @returns 应用完成
   */
  async applyEngine(settings: TrackerSettings): Promise<void> {
    await applyStateToEngine(this, settings);
  }

  /**
   * 持久化状态
   * @returns 写入完成
   */
  async persist(): Promise<void> {
    await this.store.save(this.state);
  }

  /**
   * 上报状态
   * @param settings 配置
   */
  report(settings = this.getSettings()): void {
    this.deps.report?.(
      buildLegacySyncState(this.state, settings, this.phase, this.error),
    );
  }

  /** 等待进行中的同步结束 */
  async awaitInFlight(): Promise<void> {
    if (this.inFlight) {
      await this.inFlight.catch(() => undefined);
    }
  }
}
