import type { EngineLifecycleState } from './types';

/** 基础退避时间（毫秒） */
const DEFAULT_BASE_DELAY = 1000;
/** 最大退避时间（毫秒） */
const DEFAULT_MAX_DELAY = 30000;
/** 最大重启次数 */
const DEFAULT_MAX_RESTARTS = 5;
/** 稳定运行阈值（毫秒），低于该值视为崩溃循环 */
const DEFAULT_STABLE_RESET_MS = 30000;

/** 崩溃监督依赖 */
export interface EngineSupervisorDeps {
  /** 执行一次重启，返回是否就绪 */
  restart: () => Promise<boolean>;
  /** 状态变化回调 */
  onStateChange?: (state: EngineLifecycleState) => void;
  /** 重启次数耗尽回调 */
  onExhausted?: (attempts: number) => void;
  /** 日志 */
  log?: {
    info: (message: string, detail?: unknown) => void;
    warn: (message: string, detail?: unknown) => void;
  };
  /** 基础退避 */
  baseDelayMs?: number;
  /** 最大退避 */
  maxDelayMs?: number;
  /** 最大重启次数 */
  maxRestarts?: number;
  /** 稳定运行阈值 */
  stableResetMs?: number;
  /** 当前时间 */
  now?: () => number;
}

/**
 * 引擎崩溃监督
 * 负责指数退避、最大重启次数、崩溃循环保护与生命周期状态机
 */
export class EngineSupervisor {
  /** 当前状态 */
  private state: EngineLifecycleState = 'stopped';
  /** 当前重启尝试次数 */
  private attempts = 0;
  /** 连续快速崩溃次数 */
  private quickCrashes = 0;
  /** 最近一次就绪时间 */
  private readyAt = 0;
  /** 重启定时器 */
  private timer: NodeJS.Timeout | null = null;
  /** 是否正在停止 */
  private stopping = false;

  constructor(private readonly deps: EngineSupervisorDeps) {}

  /** 当前状态 */
  getState(): EngineLifecycleState {
    return this.state;
  }

  /** 当前重启尝试次数 */
  getRestartAttempts(): number {
    return this.attempts;
  }

  /** 标记开始启动 */
  markStarting() {
    this.stopping = false;
    this.setState('starting');
  }

  /** 标记引擎就绪 */
  markReady() {
    this.readyAt = this.now();
    this.attempts = 0;
    this.setState('ready');
  }

  /** 标记引擎停止 */
  markStopped() {
    this.stopping = true;
    this.clearTimer();
    this.setState('stopped');
  }

  /** 标记引擎失败 */
  markFailed() {
    this.clearTimer();
    this.setState('failed');
  }

  /** 重置监督状态 */
  reset() {
    this.stopping = false;
    this.attempts = 0;
    this.quickCrashes = 0;
    this.readyAt = 0;
    this.clearTimer();
    this.setState('stopped');
  }

  /**
   * 处理异常退出
   * 快速连续崩溃会累积尝试次数，避免无限重启
   */
  handleUnexpectedExit() {
    if (this.stopping) {
      return;
    }
    if (this.readyAt > 0 && this.now() - this.readyAt < this.stableResetMs()) {
      this.quickCrashes += 1;
      // 首次快速崩溃仍按基础退避，后续快速崩溃逐步升级
      this.attempts = Math.max(this.attempts, this.quickCrashes - 1);
    } else {
      this.quickCrashes = 0;
      this.attempts = 0;
    }
    this.scheduleRestart();
  }

  /**
   * 安排下一次重启
   */
  private scheduleRestart() {
    if (this.timer || this.stopping) {
      return;
    }
    if (this.attempts >= this.maxRestarts()) {
      this.deps.log?.warn('engine restart attempts exhausted', {
        attempts: this.attempts,
      });
      this.setState('failed');
      this.deps.onExhausted?.(this.attempts);
      return;
    }

    const delay = Math.min(
      this.baseDelayMs() * 2 ** this.attempts,
      this.maxDelayMs(),
    );
    this.attempts += 1;
    this.setState('restarting');
    this.deps.log?.info('schedule engine restart', {
      attempt: this.attempts,
      delay,
    });
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.restartNow();
    }, delay);
  }

  /**
   * 执行重启
   */
  private async restartNow() {
    try {
      const ready = await this.deps.restart();
      if (ready) {
        this.markReady();
        return;
      }
      this.scheduleRestart();
    } catch (error) {
      this.deps.log?.warn('engine restart failed', {
        error: (error as { message?: string }).message,
      });
      this.scheduleRestart();
    }
  }

  /** 清理定时器 */
  private clearTimer() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /** 设置状态 */
  private setState(next: EngineLifecycleState) {
    if (this.state === next) {
      return;
    }
    this.state = next;
    this.deps.onStateChange?.(next);
  }

  /** 当前时间 */
  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  /** 基础退避 */
  private baseDelayMs(): number {
    return this.deps.baseDelayMs ?? DEFAULT_BASE_DELAY;
  }

  /** 最大退避 */
  private maxDelayMs(): number {
    return this.deps.maxDelayMs ?? DEFAULT_MAX_DELAY;
  }

  /** 最大重启次数 */
  private maxRestarts(): number {
    return this.deps.maxRestarts ?? DEFAULT_MAX_RESTARTS;
  }

  /** 稳定运行阈值 */
  private stableResetMs(): number {
    return this.deps.stableResetMs ?? DEFAULT_STABLE_RESET_MS;
  }
}
