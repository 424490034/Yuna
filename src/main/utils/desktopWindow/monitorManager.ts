import { screen } from 'electron';
import { debugLogger } from '../logger';
import { cancelWallpaperResume } from './wallpaperHealth';
import type {
  TaskbarAccentState,
  DisplayCoverageResult,
} from '../../types/native';

// info 暂停原因类型
export type PauseReason =
  | 'gameMode'
  | 'fullScreen'
  | 'idle'
  | 'batterySaver'
  | 'lockScreen';

// info 暂停策略类型
export type PauseStrategy = 'hide' | 'close';

// info 监控器注册项
type MonitorEntry = {
  // info 暂停原因
  reason: PauseReason;
  // info 暂停策略: hide=SW_HIDE(快速恢复) close=BrowserWindow.close(释放资源)
  strategy: PauseStrategy;
  // info 检测函数
  checkFn: () => boolean;
  // info 检测间隔(ms)
  interval: number;
  // info 上次检测结果
  lastResult: boolean;
};

// info MonitorManager 统一调度器
// info 管理所有壁纸暂停/恢复监控器，统一调度定时器，PauseReasonStack 互斥管理
class MonitorManager {
  // info 暂停原因栈
  private reasonStack: Set<PauseReason> = new Set();
  // info 已注册的监控器
  private monitors: Map<PauseReason, MonitorEntry> = new Map();
  // info 统一调度定时器
  private schedulerTimer: NodeJS.Timeout | null = null;
  // info 任务栏透明化已应用标记(运行时状态，不持久化)
  private taskbarAccentApplied: boolean = false;
  // info 窗口重建防重入标记
  private rebuilding: boolean = false;
  // info 连续异常计数器
  private errorCount: Map<PauseReason, number> = new Map();
  // info 连续异常最大次数
  private static MAX_ERROR_COUNT = 5;
  // info 暂停回调(hide策略)
  private onPauseHide: (() => boolean) | null = null;
  // info 暂停回调(close策略)
  private onPauseClose: (() => void) | null = null;
  // info 恢复回调(hide策略，可能含多显示器错峰异步恢复)
  private onResumeHide: (() => Promise<boolean> | boolean) | null = null;
  // info 恢复回调(close策略，需异步重建)
  private onResumeClose: (() => Promise<void>) | null = null;
  // info 原生模块获取函数(避免循环引用)
  private nativeGetter: (() => Record<string, unknown>) | null = null;

  // info 注入暂停/恢复回调
  injectCallbacks(callbacks: {
    onPauseHide: () => boolean;
    onPauseClose: () => void;
    onResumeHide: () => Promise<boolean> | boolean;
    onResumeClose: () => Promise<void>;
    nativeGetter: () => Record<string, unknown>;
  }): void {
    this.onPauseHide = callbacks.onPauseHide;
    this.onPauseClose = callbacks.onPauseClose;
    this.onResumeHide = callbacks.onResumeHide;
    this.onResumeClose = callbacks.onResumeClose;
    this.nativeGetter = callbacks.nativeGetter;
  }

  // info 获取原生模块实例
  private getWebNative(): Record<string, unknown> {
    return this.nativeGetter?.() ?? {};
  }

  // info 注册监控器
  register(entry: {
    reason: PauseReason;
    strategy: PauseStrategy;
    checkFn: () => boolean;
    interval: number;
  }): void {
    this.monitors.set(entry.reason, { ...entry, lastResult: false });
    debugLogger.info(
      `[MonitorManager] registered: ${entry.reason}, strategy: ${entry.strategy}, interval: ${entry.interval}ms`,
    );
  }

  // info 注销监控器
  unregister(reason: PauseReason): void {
    cancelWallpaperResume();
    this.monitors.delete(reason);
    this.reasonStack.delete(reason);
    this.errorCount.delete(reason);
    debugLogger.info(`[MonitorManager] unregistered: ${reason}`);
  }

  // info 启动统一调度
  start(): void {
    if (this.schedulerTimer) return;
    if (this.monitors.size === 0) return;

    const nextTick = new Map<PauseReason, number>();
    const baseInterval = 1000;

    this.schedulerTimer = setInterval(() => {
      const now = Date.now();
      for (const [reason, entry] of this.monitors) {
        const next = nextTick.get(reason) ?? 0;
        if (now >= next) {
          this.checkAndNotify(entry);
          nextTick.set(reason, now + entry.interval);
        }
      }
    }, baseInterval);

    debugLogger.info(
      `[MonitorManager] started, monitors: ${this.monitors.size}`,
    );
  }

  // info 停止统一调度并清理所有资源
  stop(): void {
    cancelWallpaperResume();
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    this.reasonStack.clear();
    this.errorCount.clear();
    this.rebuilding = false;
    // info 清理注入的回调，防止 stop() 后外部调用仍触发失效回调
    this.onPauseHide = null;
    this.onPauseClose = null;
    this.onResumeHide = null;
    this.onResumeClose = null;
    this.nativeGetter = null;
    for (const [, entry] of this.monitors) {
      entry.lastResult = false;
    }
    if (this.taskbarAccentApplied) {
      this.resetTaskbarAccentSafe();
    }
    debugLogger.info('[MonitorManager] stopped and cleaned up');
  }

  // info 执行单次检测(含异常捕获，先落盘结果避免异步恢复期间重复触发)
  private async checkAndNotify(entry: MonitorEntry): Promise<void> {
    try {
      const result = entry.checkFn();
      this.errorCount.set(entry.reason, 0);
      if (result !== entry.lastResult) {
        entry.lastResult = result;
        if (result) {
          this.pushReason(entry.reason);
        } else {
          await this.removeReason(entry.reason);
        }
      }
    } catch (error) {
      const count = (this.errorCount.get(entry.reason) ?? 0) + 1;
      this.errorCount.set(entry.reason, count);
      debugLogger.info(
        `[MonitorManager] checkFn error for ${entry.reason}: ${error}, count: ${count}`,
      );
      if (count >= MonitorManager.MAX_ERROR_COUNT && entry.lastResult) {
        entry.lastResult = false;
        await this.removeReason(entry.reason);
      }
    }
  }

  // info 推入暂停原因(含策略升级处理)
  pushReason(reason: PauseReason): void {
    // info 调度器未运行时忽略外部请求，避免残留无效条目
    if (!this.isRunning()) return;
    const wasEmpty = this.reasonStack.size === 0;
    const prevStrategy = wasEmpty ? null : this.getDominantStrategy();
    this.reasonStack.add(reason);

    if (wasEmpty) {
      const strategy = this.getDominantStrategy();
      this.executePause(strategy);
    } else {
      const newStrategy = this.getDominantStrategy();
      // info hide 升级为 close 时直接按 close 策略关闭，避免先恢复再立即关闭的竞态
      if (prevStrategy === 'hide' && newStrategy === 'close') {
        this.executePause('close');
      }
    }

    debugLogger.info(
      `[MonitorManager] pushReason: ${reason}, active: [${[...this.reasonStack].join(', ')}]`,
    );
  }

  // info 移除暂停原因(含策略降级处理,异步等待重建完成)
  async removeReason(reason: PauseReason): Promise<void> {
    // info 未激活的原因不触发恢复，避免重复移除导致状态抖动
    if (!this.reasonStack.has(reason)) return;
    const prevStrategy = this.getDominantStrategy();
    this.reasonStack.delete(reason);

    if (this.reasonStack.size === 0) {
      await this.executeResume(prevStrategy);
    } else {
      const newStrategy = this.getDominantStrategy();
      if (prevStrategy === 'close' && newStrategy === 'hide') {
        await this.executeResume('close');
        this.executePause('hide');
      }
    }

    debugLogger.info(
      `[MonitorManager] removeReason: ${reason}, active: [${[...this.reasonStack].join(', ')}]`,
    );
  }

  // info 获取主导策略(有 close 原因存在时返回 close，否则 hide)
  private getDominantStrategy(): PauseStrategy {
    for (const reason of this.reasonStack) {
      const entry = this.monitors.get(reason);
      if (entry?.strategy === 'close') return 'close';
      // info 未注册的监控器(如 gameMode)默认 close 策略
      if (!entry) return 'close';
    }
    return 'hide';
  }

  // info 执行暂停(根据策略选择 hide 或 close)
  private executePause(strategy: PauseStrategy): void {
    if (strategy === 'close') {
      this.onPauseClose?.();
      debugLogger.info('[MonitorManager] executePause: close strategy');
    } else {
      this.onPauseHide?.();
      debugLogger.info('[MonitorManager] executePause: hide strategy');
    }
  }

  // info 执行恢复(根据策略选择 show 或 rebuild，含防重入)
  private async executeResume(strategy: PauseStrategy): Promise<void> {
    if (strategy === 'close') {
      if (this.rebuilding) return;
      this.rebuilding = true;
      try {
        await this.onResumeClose?.();
        debugLogger.info(
          '[MonitorManager] executeResume: close strategy (rebuild)',
        );
      } catch (error) {
        debugLogger.info(`[MonitorManager] rebuild failed: ${error}`);
      } finally {
        this.rebuilding = false;
      }
    } else {
      await this.onResumeHide?.();
      debugLogger.info('[MonitorManager] executeResume: hide strategy');
    }
  }

  // info 获取当前暂停原因集合
  getActiveReasons(): ReadonlySet<PauseReason> {
    return this.reasonStack;
  }

  // info 是否正在运行
  isRunning(): boolean {
    return this.schedulerTimer !== null;
  }

  // info 设置任务栏透明化(SEH防护)
  setTaskbarAccentSafe(state: TaskbarAccentState, color: number): void {
    try {
      const web = this.getWebNative();
      const setTaskbarAccent = web.setTaskbarAccent as
        | ((state: TaskbarAccentState, color: number) => boolean)
        | undefined;
      if (typeof setTaskbarAccent === 'function') {
        const result = setTaskbarAccent(state, color);
        if (result) {
          this.taskbarAccentApplied = true;
        }
      }
    } catch (error) {
      debugLogger.info(`[MonitorManager] setTaskbarAccent error: ${error}`);
    }
  }

  // info 重置任务栏样式(SEH防护)
  resetTaskbarAccentSafe(): void {
    try {
      const web = this.getWebNative();
      const resetTaskbarAccent = web.resetTaskbarAccent as
        | (() => boolean)
        | undefined;
      if (typeof resetTaskbarAccent === 'function') {
        resetTaskbarAccent();
      }
    } catch (error) {
      debugLogger.info(`[MonitorManager] resetTaskbarAccent error: ${error}`);
    } finally {
      this.taskbarAccentApplied = false;
    }
  }
}

// info 导出单例
export const monitorManager = new MonitorManager();

// info F2 窗口覆盖检测 checkFn 工厂
export const createFullScreenCheckFn = (
  threshold: number,
  nativeGetter: () => Record<string, unknown>,
): (() => boolean) => {
  return (): boolean => {
    const web = nativeGetter();
    const isDisplayCoveredEx = web.isDisplayCoveredEx as
      | ((...args: number[]) => DisplayCoverageResult)
      | undefined;
    if (typeof isDisplayCoveredEx !== 'function') return false;
    const displays = screen.getAllDisplays();
    for (const display of displays) {
      const { x, y, width, height } = display.bounds;
      const sf = display.scaleFactor;
      const result: DisplayCoverageResult = isDisplayCoveredEx(
        Math.round(x * sf),
        Math.round(y * sf),
        Math.round((x + width) * sf),
        Math.round((y + height) * sf),
        threshold,
      );
      if (result.isCovered) return true;
    }
    return false;
  };
};

// info F3 空闲检测 checkFn 工厂
export const createIdleCheckFn = (
  thresholdSeconds: number,
  nativeGetter: () => Record<string, unknown>,
): (() => boolean) => {
  return (): boolean => {
    const web = nativeGetter();
    const isUserIdle = web.isUserIdle as
      | ((threshold?: number) => boolean)
      | undefined;
    if (typeof isUserIdle !== 'function') return false;
    return isUserIdle(thresholdSeconds);
  };
};

// info F4 节电检测 checkFn 工厂
export const createBatterySaverCheckFn = (
  nativeGetter: () => Record<string, unknown>,
): (() => boolean) => {
  return (): boolean => {
    const web = nativeGetter();
    const isBatterySaver = web.isBatterySaver as (() => boolean) | undefined;
    if (typeof isBatterySaver !== 'function') return false;
    return isBatterySaver();
  };
};

// info F5 锁屏检测 checkFn 工厂
export const createLockScreenCheckFn = (
  nativeGetter: () => Record<string, unknown>,
): (() => boolean) => {
  return (): boolean => {
    const web = nativeGetter();
    const isSessionLocked = web.isSessionLocked as (() => boolean) | undefined;
    if (typeof isSessionLocked !== 'function') return false;
    return isSessionLocked();
  };
};
