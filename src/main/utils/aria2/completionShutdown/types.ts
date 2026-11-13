import type { Aria2MonitorTask } from '../types/monitor';

/** 完成后关机阶段 */
export type CompletionShutdownPhase =
  | 'off'
  | 'waiting'
  | 'countdown'
  | 'preparing'
  | 'requested'
  | 'failed';

/** 完成后关机失败原因 */
export type CompletionShutdownErrorCode =
  | 'unavailable'
  | 'prepare-failed'
  | 'timeout'
  | 'failed';

/** 推送与查询共享的状态快照 */
export interface CompletionShutdownState {
  /** 当前平台是否支持系统关机 */
  supported: boolean;
  /** 当前阶段 */
  phase: CompletionShutdownPhase;
  /** 倒计时截止时间（毫秒时间戳） */
  deadline: number | null;
  /** 失败原因代码 */
  error: CompletionShutdownErrorCode | null;
  /** 失败原始信息 */
  message: string | null;
}

/** 关机准备租约 */
export interface ShutdownPreparation {
  /** 等待收尾动作完成 */
  drain(): Promise<void>;
  /** 是否出现新的未完成任务 */
  hasIncomingWork(): boolean;
  /** 释放租约 */
  release(): void;
}

/** 状态机依赖 */
export interface CompletionShutdownDependencies {
  /** 平台能力标记 */
  supported: boolean;
  /** 读取最近任务快照 */
  getTasks(): Aria2MonitorTask[];
  /** 监控是否已完成首轮基线建立 */
  isReady(): boolean;
  /** 校验平台关机能力 */
  probe(): Promise<void>;
  /** 创建关机准备租约 */
  prepare(): ShutdownPreparation;
  /** 保存会话并停止引擎 */
  save(): Promise<void>;
  /** 调用系统关机 */
  requestShutdown(): Promise<void>;
  /** 状态变化回调 */
  onState(state: CompletionShutdownState): void;
  /** 错误日志回调 */
  onError(error: unknown): void;
  /** 墙钟时间（测试可注入） */
  now?(): number;
  /** 单调时钟（测试可注入） */
  monotonicNow?(): number;
}

/** 持久化的开关意图 */
export interface CompletionShutdownPersistedState {
  /** 是否启用 */
  enabled: boolean;
  /** 更新时间 */
  updatedAt: number;
}

/** 开关意图存储 */
export interface CompletionShutdownStore {
  /** 读取启用意图 */
  loadEnabled(): boolean;
  /** 写入启用意图 */
  saveEnabled(enabled: boolean): void;
}
