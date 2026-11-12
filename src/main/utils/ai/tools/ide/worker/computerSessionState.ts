// info 桌面会话状态机（纯核心）：只维护阶段与崩溃计数，不做 IO，便于单测
// info 阶段语义：idle 尚未创建、ready 可用、restarting 重建中、closed 已关闭待按需重建、failed 重启预算耗尽

/** 桌面会话阶段 */
export type ComputerSessionPhase = 'idle' | 'ready' | 'restarting' | 'closed' | 'failed';

/** 默认自动重建次数上限 */
export const COMPUTER_SESSION_DEFAULT_MAX_RESTARTS = 3;

/** 会话状态快照 */
export interface ComputerSessionState {
  /** 当前阶段 */
  phase: ComputerSessionPhase;
  /** 已记录的连续异常退出次数 */
  crashes: number;
  /** 自动重建次数上限 */
  maxRestarts: number;
}

/** 取用决策 */
export type ComputerSessionAcquireDecision =
  | { type: 'use' }
  | { type: 'rebuild' }
  | { type: 'restarting' }
  | { type: 'failed'; crashes: number; maxRestarts: number };

/** 异常退出决策 */
export type ComputerSessionCrashDecision =
  | { type: 'ignore' }
  | { type: 'rebuild'; crashes: number; maxRestarts: number }
  | { type: 'failed'; crashes: number; maxRestarts: number };

/** 桌面会话状态机（纯函数式状态迁移，不持有任何运行时资源） */
export class ComputerSessionStateMachine {
  /** 当前阶段 */
  #phase: ComputerSessionPhase = 'idle';

  /** 连续异常退出次数 */
  #crashes = 0;

  /** 自动重建次数上限 */
  readonly #maxRestarts: number;

  constructor(maxRestarts: number = COMPUTER_SESSION_DEFAULT_MAX_RESTARTS) {
    this.#maxRestarts = Number.isFinite(maxRestarts)
      ? Math.max(0, Math.trunc(maxRestarts))
      : COMPUTER_SESSION_DEFAULT_MAX_RESTARTS;
  }

  /** 当前状态快照 */
  get state(): ComputerSessionState {
    return {
      phase: this.#phase,
      crashes: this.#crashes,
      maxRestarts: this.#maxRestarts,
    };
  }

  /** 是否处于关闭待重建态 */
  isClosed(): boolean {
    return this.#phase === 'closed';
  }

  /** 请求取用会话：返回直接使用、需要重建或不可用 */
  beginAcquire(): ComputerSessionAcquireDecision {
    if (this.#phase === 'ready') {
      return { type: 'use' };
    }
    if (this.#phase === 'restarting') {
      return { type: 'restarting' };
    }
    if (this.#phase === 'failed') {
      return {
        type: 'failed',
        crashes: this.#crashes,
        maxRestarts: this.#maxRestarts,
      };
    }
    // info idle / closed 均按需重建；关闭态不是进程级永久禁用
    this.#phase = 'restarting';
    return { type: 'rebuild' };
  }

  /** 标记会话已就绪（关闭或失败状态不被迟到的完成覆盖） */
  markReady(): void {
    if (this.#phase === 'idle' || this.#phase === 'restarting') {
      this.#phase = 'ready';
    }
  }

  /** 标记重建失败：回到可再次重建的空闲态，保留重试能力 */
  markRebuildFailed(): void {
    if (this.#phase === 'restarting') {
      this.#phase = 'idle';
    }
  }

  /** 标记一次成功调用：重置连续异常计数 */
  markInvocationSuccess(): void {
    if (this.#phase === 'ready') {
      this.#crashes = 0;
    }
  }

  /** 标记会话关闭：释放当前生成，下次调用重新创建 */
  markClosed(): void {
    this.#phase = 'closed';
    this.#crashes = 0;
  }

  /** 登记一次异常退出：未超上限则请求重建，超过上限进入失败态 */
  noteCrash(): ComputerSessionCrashDecision {
    if (this.#phase === 'failed') {
      return {
        type: 'failed',
        crashes: this.#crashes,
        maxRestarts: this.#maxRestarts,
      };
    }
    // info 关闭或已在重建中：忽略重复事件，避免重复计数与重复重建
    if (this.#phase === 'closed' || this.#phase === 'restarting') {
      return { type: 'ignore' };
    }
    this.#crashes += 1;
    if (this.#crashes > this.#maxRestarts) {
      this.#phase = 'failed';
      return {
        type: 'failed',
        crashes: this.#crashes,
        maxRestarts: this.#maxRestarts,
      };
    }
    this.#phase = 'restarting';
    return {
      type: 'rebuild',
      crashes: this.#crashes,
      maxRestarts: this.#maxRestarts,
    };
  }
}
