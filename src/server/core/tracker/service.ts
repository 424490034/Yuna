import type { ServerSettings } from '../settings';
import { normalizeTrackerSourceUrl, normalizeTrackers } from '../settings';
import { computeEffectiveTrackers } from './effective';
import { DEFAULT_MAX_SAMPLES, mergeProbeResults } from './state';
import type {
  TrackerProbeResult,
  TrackerServiceOptions,
  TrackerState,
  TrackerStatusView,
} from './types';

/** Tracker 健康与同步服务 */
export class TrackerService {
  /** 服务依赖 */
  private readonly options: TrackerServiceOptions;
  /** 状态缓存 */
  private state: TrackerState | null = null;
  /** 操作串行锁 */
  private lock: Promise<void> = Promise.resolve();

  constructor(options: TrackerServiceOptions) {
    this.options = options;
  }

  /**
   * 串行执行状态操作，避免并发覆盖
   * @param operation 操作
   * @returns 操作结果
   */
  private withLock<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.lock.then(operation, operation);
    this.lock = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  /**
   * 读取状态缓存，首次读取失败时使用空状态
   * @returns 健康状态
   */
  private async loadState(): Promise<TrackerState> {
    if (!this.state) {
      this.state = await this.options.store.read();
    }
    return this.state;
  }

  /**
   * 写入状态并刷新缓存
   * @param state 健康状态
   */
  private async saveState(state: TrackerState): Promise<void> {
    await this.options.store.write(state);
    this.state = state;
  }

  /**
   * 当前时间
   * @returns 毫秒时间戳
   */
  private now(): number {
    return this.options.now ? this.options.now() : Date.now();
  }

  /**
   * 计算有效 Tracker
   * @param settings 设置
   * @param state 健康状态
   * @returns 有效 Tracker
   */
  private resolveEffective(
    settings: ServerSettings,
    state: TrackerState,
  ): string[] {
    return computeEffectiveTrackers({
      trackers: settings.trackers,
      blacklist: settings.blacklist,
      health: settings.probeEnabled ? state.entries : {},
      minSuccessRate: settings.minSuccessRate,
      minSamples: this.options.minSamples,
    });
  }

  /**
   * 构建接口视图
   * @param settings 设置
   * @param state 健康状态
   * @returns 状态视图
   */
  private toView(
    settings: ServerSettings,
    state: TrackerState,
  ): TrackerStatusView {
    return {
      trackers: [...settings.trackers],
      effective: this.resolveEffective(settings, state),
      blacklist: [...settings.blacklist],
      health: state.entries,
      lastSyncAt: state.lastSyncAt,
      settings,
    };
  }

  /**
   * 将健康过滤后的列表下发引擎
   * @param settings 设置
   * @param state 健康状态
   */
  private async applyEngine(
    settings: ServerSettings,
    state: TrackerState,
  ): Promise<void> {
    await this.options.updateSettings(
      {},
      { effectiveTrackers: this.resolveEffective(settings, state) },
    );
  }

  /**
   * 查询 Tracker 状态
   * @returns 状态视图
   */
  async getStatus(): Promise<TrackerStatusView> {
    return this.withLock(async () => {
      const settings = await this.options.getSettings();
      const state = await this.loadState();
      return this.toView(settings, state);
    });
  }

  /**
   * 更新黑名单并立即应用
   * @param blacklist 黑名单
   * @returns 状态视图
   */
  async setBlacklist(blacklist: string[]): Promise<TrackerStatusView> {
    return this.withLock(async () => {
      const settings = await this.options.updateSettings({ blacklist });
      const state = await this.loadState();
      await this.applyEngine(settings, state);
      return this.toView(settings, state);
    });
  }

  /**
   * 更新 Tracker 选项并立即应用
   * @param patch 部分设置
   * @returns 状态视图
   */
  async updateOptions(
    patch: Partial<ServerSettings>,
  ): Promise<TrackerStatusView> {
    return this.withLock(async () => {
      const settings = await this.options.updateSettings(patch);
      const state = await this.loadState();
      await this.applyEngine(settings, state);
      return this.toView(settings, state);
    });
  }

  /**
   * 探测当前 Tracker 并持久化健康状态
   * @returns 状态视图
   */
  async probeAll(): Promise<TrackerStatusView> {
    return this.withLock(async () => {
      const settings = await this.options.getSettings();
      const previous = await this.loadState();
      if (settings.trackers.length === 0) {
        return this.toView(settings, previous);
      }
      const results: TrackerProbeResult[] = await this.options.probe(
        settings.trackers,
      );
      const next = mergeProbeResults(
        previous,
        results,
        this.now(),
        this.options.maxSamples ?? DEFAULT_MAX_SAMPLES,
      );
      await this.saveState(next);
      await this.applyEngine(settings, next);
      return this.toView(settings, next);
    });
  }

  /**
   * 从订阅源同步 Tracker，可选覆盖源地址
   * @param input 同步入参
   * @returns 状态视图
   */
  async sync(input: { sourceUrl?: string } = {}): Promise<TrackerStatusView> {
    return this.withLock(async () => {
      const current = await this.options.getSettings();
      const sourceUrl = normalizeTrackerSourceUrl(
        input.sourceUrl ?? current.sourceUrl,
      );
      const trackers = normalizeTrackers(
        await this.options.fetchList(sourceUrl),
      );
      const settings = await this.options.updateSettings({
        trackers,
        sourceUrl,
      });
      const previous = await this.loadState();
      const now = this.now();
      let next: TrackerState = {
        ...previous,
        updatedAt: now,
        lastSyncAt: now,
      };
      if (settings.probeEnabled && settings.trackers.length > 0) {
        const results = await this.options.probe(settings.trackers);
        next = mergeProbeResults(
          next,
          results,
          now,
          this.options.maxSamples ?? DEFAULT_MAX_SAMPLES,
        );
      }
      await this.saveState(next);
      await this.applyEngine(settings, next);
      return this.toView(settings, next);
    });
  }
}
