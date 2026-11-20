// info 显示生命周期：按所有者轮次持有显示、对话框暂停与恢复、统一释放
// info 释放只针对显示断言，不销毁输入 worker 或会话状态；恢复时重建断言

import { DisplayAwake, type DisplayAwakeKeeper } from './displayAwake';
import { createDisplayKeeper } from './displayKeeper';

/** 显示提供者工厂 */
export type DisplayLifecycleKeeperFactory = () => DisplayAwakeKeeper;

/** 所有者轮次阶段 */
export type DisplayTurnPhase = 'idle' | 'active' | 'paused';

/** 所有者轮次状态 */
interface OwnerTurnState {
  /** 阶段 */
  phase: DisplayTurnPhase;
  /** 轮次序号（对话框恢复后递增） */
  turn: number;
  /** 等待用户回答的审批对话框数量 */
  dialogDepth: number;
}

/** 显示生命周期状态快照 */
export interface DisplayLifecycleStatus {
  /** 所有者阶段 */
  phase: DisplayTurnPhase;
  /** 所有者轮次序号 */
  turn: number;
  /** 对话框是否打开 */
  dialogOpen: boolean;
  /** 是否真实持有显示断言 */
  holding: boolean;
  /** 提供者种类 */
  keeperKind: string;
  /** 提供者不可用原因 */
  keeperReason: string | null;
  /** 断言进程 pid */
  keeperPid: number | undefined;
}

/** 生命周期选项 */
export interface DisplayLifecycleOptions {
  /** 提供者工厂 */
  keeperFactory?: DisplayLifecycleKeeperFactory;
  /** 轮次外活动宽限期（毫秒） */
  graceMs?: number;
}

/** 显示生命周期（进程级共享） */
export class DisplayLifecycle {
  /** 显示常亮断言 */
  readonly #awake: DisplayAwake;

  /** 提供者 */
  readonly #keeper: DisplayAwakeKeeper;

  /** 所有者状态 */
  readonly #owners = new Map<string, OwnerTurnState>();

  constructor(options: DisplayLifecycleOptions = {}) {
    this.#keeper =
      options.keeperFactory?.() ?? createDisplayKeeper();
    this.#awake = new DisplayAwake({
      keeper: this.#keeper,
      ...(options.graceMs !== undefined ? { graceMs: options.graceMs } : {}),
    });
  }

  /** 轮次开始：从此刻起的活动持有到轮次结束 */
  beginTurn(ownerId: string): void {
    const state = this.#owner(ownerId);
    state.turn += 1;
    state.phase = 'active';
    // info 新轮次开始不沿用上一轮挂起的对话框计数
    state.dialogDepth = 0;
    this.#syncArmed();
  }

  /** 轮次结束：释放轮次持有的显示断言 */
  endTurn(ownerId: string): void {
    const state = this.#owner(ownerId);
    state.phase = 'idle';
    state.dialogDepth = 0;
    if (!this.#hasActiveOwner()) {
      this.#awake.releaseTurn();
    }
  }

  /** 对话框打开：暂停显示持有，等用户回答 */
  pauseForDialog(ownerId: string): void {
    const state = this.#owner(ownerId);
    state.dialogDepth += 1;
    if (state.phase === 'active') {
      state.phase = 'paused';
      if (!this.#hasActiveOwner()) {
        this.#awake.releaseTurn();
      }
    }
  }

  /** 对话框关闭：恢复被暂停的轮次；未暂停或轮次已结束时不动作 */
  resumeAfterDialog(ownerId: string): void {
    const state = this.#owners.get(ownerId);
    if (!state || state.dialogDepth === 0) {
      return;
    }
    state.dialogDepth -= 1;
    if (state.dialogDepth > 0 || state.phase !== 'paused') {
      return;
    }
    state.phase = 'active';
    state.turn += 1;
    this.#syncArmed();
  }

  /** 电脑操作活动：轮次内维持到轮次结束，轮次外按宽限期持有 */
  noteActivity(ownerId?: string): void {
    if (ownerId && this.#owners.get(ownerId)?.phase === 'active') {
      this.#syncArmed();
    }
    this.#awake.hold();
  }

  /** 读取状态快照 */
  status(ownerId?: string): DisplayLifecycleStatus {
    const state = ownerId ? this.#owners.get(ownerId) : undefined;
    return {
      phase: state?.phase ?? 'idle',
      turn: state?.turn ?? 0,
      dialogOpen: (state?.dialogDepth ?? 0) > 0,
      holding: this.#awake.isHolding(),
      keeperKind: this.#keeper.kind,
      keeperReason: this.#keeper.reason,
      keeperPid: this.#keeper.pid(),
    };
  }

  /** 释放全部显示断言与所有者状态 */
  dispose(): void {
    this.#owners.clear();
    this.#awake.release();
  }

  /** 读取或创建所有者状态 */
  #owner(ownerId: string): OwnerTurnState {
    const existing = this.#owners.get(ownerId);
    if (existing) {
      return existing;
    }
    const created: OwnerTurnState = { phase: 'idle', turn: 0, dialogDepth: 0 };
    this.#owners.set(ownerId, created);
    return created;
  }

  /** 是否存在活动轮次 */
  #hasActiveOwner(): boolean {
    for (const state of this.#owners.values()) {
      if (state.phase === 'active') {
        return true;
      }
    }
    return false;
  }

  /** 同步轮次持有标记 */
  #syncArmed(): void {
    if (this.#hasActiveOwner()) {
      this.#awake.holdUntilReleased();
    }
  }
}

/** 进程级共享生命周期 */
let sharedLifecycle: DisplayLifecycle | null = null;

/** 读取进程级生命周期 */
export function getDisplayLifecycle(): DisplayLifecycle {
  if (!sharedLifecycle) {
    sharedLifecycle = new DisplayLifecycle();
  }
  return sharedLifecycle;
}

/** 开始电脑操作轮次（所有者缺省时忽略） */
export function beginComputerDisplayTurn(ownerId: string | null | undefined): void {
  if (ownerId) {
    getDisplayLifecycle().beginTurn(ownerId);
  }
}

/** 结束电脑操作轮次（所有者缺省时忽略） */
export function endComputerDisplayTurn(ownerId: string | null | undefined): void {
  if (ownerId) {
    getDisplayLifecycle().endTurn(ownerId);
  }
}

/** 审批对话框打开时暂停显示持有 */
export function pauseComputerDisplayForDialog(ownerId: string): void {
  getDisplayLifecycle().pauseForDialog(ownerId);
}

/** 审批对话框关闭后恢复显示持有 */
export function resumeComputerDisplayAfterDialog(ownerId: string): void {
  getDisplayLifecycle().resumeAfterDialog(ownerId);
}

/** 记录电脑操作活动 */
export function noteComputerActivity(ownerId?: string): void {
  getDisplayLifecycle().noteActivity(ownerId);
}

/** 重置进程级生命周期（仅测试使用） */
export function resetDisplayLifecycleForTests(): void {
  sharedLifecycle?.dispose();
  sharedLifecycle = null;
}
