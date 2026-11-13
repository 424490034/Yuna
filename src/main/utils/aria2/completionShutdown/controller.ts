import type { Aria2MonitorTask } from '../types/monitor';
import { isTaskFinished } from './taskState';
import type {
  CompletionShutdownDependencies,
  CompletionShutdownErrorCode,
  CompletionShutdownState,
  ShutdownPreparation,
} from './types';

/** 关机倒计时时长（毫秒） */
export const COMPLETION_SHUTDOWN_COUNTDOWN_MS = 60_000;

/** 关机准备超时时间（毫秒） */
const PREPARATION_TIMEOUT_MS = 10_000;

/** 系统时钟跳变阈值（毫秒） */
const CLOCK_JUMP_THRESHOLD_MS = 5_000;

/**
 * 归一化失败原因
 * @param error 原始错误
 * @returns 原因代码
 */
const toErrorCode = (error: unknown): CompletionShutdownErrorCode => {
  if (
    error instanceof Error &&
    (error as { code?: string }).code === 'unavailable'
  ) {
    return 'unavailable';
  }
  return 'failed';
};

/**
 * 完成后关机状态机
 * 仅在启用后观察到的任务全部完成时触发，历史已完成任务不会自动触发
 */
export class CompletionShutdownController {
  /** 当前状态 */
  private state: CompletionShutdownState;

  /** 操作代次，用于丢弃过期异步结果 */
  private generation = 0;

  /** 参与关机的任务集合 */
  private participants = new Set<string>();

  /** 启用时的历史已完成任务基线 */
  private historical: Set<string> | null = null;

  /** 是否正在校验平台能力 */
  private authorizing = false;

  /** 倒计时定时器 */
  private timer: ReturnType<typeof setInterval> | null = null;

  /** 上一次墙钟时间 */
  private lastTick = 0;

  /** 上一次单调时钟时间 */
  private lastMonotonicTick = 0;

  /** 单调时钟截止时间 */
  private monotonicDeadline = 0;

  /** 当前准备租约 */
  private preparation: ShutdownPreparation | null = null;

  /** 是否已释放 */
  private disposed = false;

  constructor(private readonly deps: CompletionShutdownDependencies) {
    this.state = {
      supported: deps.supported,
      phase: 'off',
      deadline: null,
      error: null,
      message: null,
    };
  }

  /**
   * 读取墙钟时间
   * @returns 时间戳
   */
  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }

  /**
   * 读取单调时钟
   * @returns 单调时间
   */
  private monotonicNow(): number {
    return this.deps.monotonicNow ? this.deps.monotonicNow() : performance.now();
  }

  /**
   * 读取当前状态
   * @returns 状态副本
   */
  getState(): CompletionShutdownState {
    return { ...this.state };
  }

  /**
   * 启用或关闭完成后关机
   * @param enabled 是否启用
   * @returns 最新状态
   */
  async setEnabled(enabled: boolean): Promise<CompletionShutdownState> {
    if (this.disposed) {
      return this.getState();
    }
    if (!enabled) {
      this.cancel();
      return this.getState();
    }
    if (
      this.authorizing ||
      ['waiting', 'countdown', 'preparing', 'requested'].includes(
        this.state.phase,
      )
    ) {
      return this.getState();
    }

    const generation = ++this.generation;
    this.participants.clear();
    this.historical = null;
    this.authorizing = true;
    this.collectTasks();
    try {
      if (!this.deps.supported) {
        throw Object.assign(new Error('当前平台不支持系统关机'), {
          code: 'unavailable',
        });
      }
      await this.deps.probe();
    } catch (error) {
      if (generation === this.generation) {
        this.authorizing = false;
        this.deps.onError(error);
        this.update(
          'failed',
          null,
          'unavailable',
          error instanceof Error ? error.message : String(error),
        );
      }
      return this.getState();
    }

    if (generation !== this.generation) {
      return this.getState();
    }
    this.authorizing = false;
    this.update('waiting');
    this.lastTick = this.now();
    this.lastMonotonicTick = this.monotonicNow();
    this.timer = setInterval(() => this.evaluate(), 1_000);
    this.evaluate();
    return this.getState();
  }

  /**
   * 取消并清理倒计时
   */
  cancel(): void {
    ++this.generation;
    this.clearTimer();
    this.preparation?.release();
    this.preparation = null;
    this.participants.clear();
    this.historical = null;
    this.authorizing = false;
    this.update('off');
  }

  /**
   * 新任务或连接变化打断倒计时
   */
  interrupt(): void {
    if (this.state.phase !== 'countdown' && this.state.phase !== 'preparing') {
      return;
    }
    ++this.generation;
    this.preparation?.release();
    this.preparation = null;
    this.update('waiting');
  }

  /**
   * 评估任务是否全部完成
   */
  evaluate(): void {
    if (this.authorizing) {
      this.collectTasks();
      return;
    }
    if (['waiting', 'countdown', 'preparing'].includes(this.state.phase)) {
      this.observeClock();
    }
    if (this.state.phase === 'preparing') {
      if (!this.ready()) {
        this.interrupt();
      }
      return;
    }
    if (this.state.phase !== 'waiting' && this.state.phase !== 'countdown') {
      return;
    }
    if (!this.ready()) {
      if (this.state.phase === 'countdown') {
        this.interrupt();
      }
      return;
    }
    if (this.state.phase === 'waiting') {
      this.monotonicDeadline = this.monotonicNow() + COMPLETION_SHUTDOWN_COUNTDOWN_MS;
      this.update('countdown', this.now() + COMPLETION_SHUTDOWN_COUNTDOWN_MS);
      return;
    }
    if (
      this.state.deadline !== null &&
      this.monotonicNow() >= this.monotonicDeadline
    ) {
      void this.execute();
    }
  }

  /**
   * 检测休眠或系统时钟跳变
   */
  private observeClock(): void {
    const wall = this.now();
    const monotonic = this.monotonicNow();
    const elapsed = monotonic - this.lastMonotonicTick;
    if (
      elapsed > CLOCK_JUMP_THRESHOLD_MS ||
      Math.abs(wall - this.lastTick - elapsed) > CLOCK_JUMP_THRESHOLD_MS
    ) {
      this.interrupt();
    }
    this.lastTick = wall;
    this.lastMonotonicTick = monotonic;
  }

  /**
   * 收集并维护参与关机的任务
   * @returns 当前任务快照，监控未就绪时返回 null
   */
  private collectTasks(): Aria2MonitorTask[] | null {
    if (!this.deps.isReady()) {
      return null;
    }
    const tasks = this.deps
      .getTasks()
      .filter((task) => task.status !== 'removed');
    this.historical ??= new Set(
      tasks
        .filter((task) => task.status === 'complete')
        .map((task) => task.gid),
    );
    const ids = new Set(tasks.map((task) => task.gid));
    // 移除参与任务视为取消计划，删除并不等于完成
    if ([...this.participants].some((gid) => !ids.has(gid))) {
      this.cancel();
      return null;
    }
    let added = false;
    for (const task of tasks) {
      const isHistorical =
        this.historical.has(task.gid) && task.status === 'complete';
      if (!isHistorical && !this.participants.has(task.gid)) {
        this.participants.add(task.gid);
        added = true;
      }
    }
    if (added) {
      this.interrupt();
    }
    return tasks;
  }

  /**
   * 判断是否满足关机条件
   * @returns 是否全部完成且存在参与任务
   */
  private ready(): boolean {
    const tasks = this.collectTasks();
    return (
      tasks !== null && this.participants.size > 0 && tasks.every(isTaskFinished)
    );
  }

  /**
   * 执行关机准备与系统关机
   */
  private async execute(): Promise<void> {
    const generation = ++this.generation;
    this.update('preparing');
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let preparation: ShutdownPreparation | undefined;
    const current = () => generation === this.generation && !this.disposed;
    try {
      preparation = this.deps.prepare();
      this.preparation = preparation;
      const lease = preparation;
      let saved = false;
      await Promise.race([
        lease.drain().then(async () => {
          if (
            !current() ||
            lease.hasIncomingWork() ||
            !this.ready() ||
            !current()
          ) {
            return;
          }
          await this.deps.save();
          saved = true;
        }),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(
            () => reject(new Error('关机准备超时')),
            PREPARATION_TIMEOUT_MS,
          );
        }),
      ]);
      if (!current()) {
        return;
      }
      this.observeClock();
      if (!current()) {
        return;
      }
      if (!saved || lease.hasIncomingWork() || !this.ready() || !current()) {
        if (current()) {
          this.update('waiting');
        }
        return;
      }
      // 最后检查与系统调用之间不再等待，避免新任务插入
      this.clearTimer();
      this.update('requested');
      if (!current()) {
        return;
      }
      await this.deps.requestShutdown();
    } catch (error) {
      if (current()) {
        ++this.generation;
        this.clearTimer();
        this.deps.onError(error);
        const timeoutError =
          error instanceof Error && error.message === '关机准备超时';
        this.update(
          'failed',
          null,
          timeoutError ? 'timeout' : toErrorCode(error),
          error instanceof Error ? error.message : String(error),
        );
      }
    } finally {
      if (timeout !== undefined) {
        clearTimeout(timeout);
      }
      preparation?.release();
      if (this.preparation === preparation) {
        this.preparation = null;
      }
    }
  }

  /**
   * 更新状态并回调
   * @param phase 阶段
   * @param deadline 截止时间
   * @param error 失败原因
   * @param message 失败详情
   */
  private update(
    phase: CompletionShutdownState['phase'],
    deadline: number | null = null,
    error: CompletionShutdownErrorCode | null = null,
    message: string | null = null,
  ): void {
    this.state = {
      supported: this.deps.supported,
      phase,
      deadline,
      error,
      message,
    };
    this.deps.onState(this.getState());
  }

  /**
   * 清理倒计时定时器
   */
  private clearTimer(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
    }
    this.timer = null;
  }

  /**
   * 释放状态机
   */
  dispose(): void {
    this.disposed = true;
    this.cancel();
  }
}
