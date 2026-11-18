import type { ServerSettings } from '../settings';

/** 调度器依赖 */
export interface TrackerSyncSchedulerOptions {
  /** 同步服务 */
  service: {
    /** 从订阅源同步 */
    sync(input: { sourceUrl?: string }): Promise<unknown>;
  };
  /** 读取设置 */
  getSettings: () => Promise<ServerSettings>;
  /** 错误回调 */
  onError?: (error: unknown) => void;
}

/**
 * 计算调度键，未启用时为空字符串
 * @param settings 设置
 * @returns 调度键
 */
const toScheduleKey = (settings: ServerSettings): string => {
  const sourceUrl = (settings.sourceUrl ?? '').trim();
  if (settings.autoSyncHours <= 0 || !sourceUrl) {
    return '';
  }
  return `${settings.autoSyncHours}|${sourceUrl}`;
};

/** Tracker 定时同步调度器 */
export class TrackerSyncScheduler {
  /** 调度依赖 */
  private readonly options: TrackerSyncSchedulerOptions;
  /** 定时器 */
  private timer: ReturnType<typeof setInterval> | null = null;
  /** 是否已启动 */
  private started = false;
  /** 是否有同步在执行 */
  private running = false;
  /** 当前调度键 */
  private scheduleKey = '';

  constructor(options: TrackerSyncSchedulerOptions) {
    this.options = options;
  }

  /**
   * 清理定时器
   */
  private clearTimer(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /**
   * 执行一次同步，失败回调且不抛出
   * @param sourceUrl 源地址
   */
  private async run(sourceUrl: string): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = true;
    try {
      await this.options.service.sync({ sourceUrl });
    } catch (error) {
      this.options.onError?.(error);
    } finally {
      this.running = false;
    }
  }

  /**
   * 应用设置并重建定时器
   * @param settings 设置
   * @param runImmediately 是否立即同步
   */
  private configure(settings: ServerSettings, runImmediately: boolean): void {
    const key = toScheduleKey(settings);
    const wasEnabled = this.scheduleKey !== '';
    if (key === this.scheduleKey && this.timer && !runImmediately) {
      return;
    }
    this.scheduleKey = key;
    this.clearTimer();
    if (!key) {
      return;
    }
    const sourceUrl = (settings.sourceUrl ?? '').trim();
    if (runImmediately || !wasEnabled) {
      void this.run(sourceUrl);
    }
    this.timer = setInterval(
      () => void this.run(sourceUrl),
      settings.autoSyncHours * 3600 * 1000,
    );
    this.timer.unref?.();
  }

  /**
   * 启动调度器，按当前设置执行首轮同步
   */
  async start(): Promise<void> {
    if (this.started) {
      return;
    }
    this.started = true;
    try {
      this.configure(await this.options.getSettings(), true);
    } catch (error) {
      this.options.onError?.(error);
    }
  }

  /**
   * 停止调度器并清理定时器
   */
  stop(): void {
    this.started = false;
    this.scheduleKey = '';
    this.clearTimer();
  }

  /**
   * 设置变化时重建定时器
   * @param settings 设置
   */
  applySettings(settings: ServerSettings): void {
    if (!this.started) {
      return;
    }
    this.configure(settings, false);
  }
}
