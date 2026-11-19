/**
 * 流式分发契约（CL2）
 * 文件所有权冲突、暂停/恢复/取消控制与结果账目的类型收敛。
 */
import type {
  CleanseDiagnostic,
  CleanseDispatchResult,
  CleanseProgressEvent,
  CleanseRepairBatch,
  CleanseRepairExecutor,
} from './types';

/** 文件所有权冲突动作：转交原代理 / 释放后重派 / 取消丢弃 */
export type CleanseConflictAction = 'steered' | 'requeued' | 'cancelled';

/** 文件所有权冲突记录（迟到诊断命中在跑代理持有的文件） */
export interface CleanseOwnershipConflict {
  /** 冲突文件键（空串表示项目级） */
  file: string;
  /** 持有该文件的代理序号 */
  worker: number;
  /** 处置动作 */
  action: CleanseConflictAction;
}

/** 分发控制器（暂停/恢复/取消） */
export interface CleanseDispatchControl {
  /** 暂停派发：已入队诊断保留，不新开批次 */
  pause(): void;
  /** 恢复派发 */
  resume(): void;
  /** 取消：停止新派发，在跑批次自然收尾，未派发诊断保留在结果中 */
  cancel(): void;
}

/** 流式分发选项 */
export interface CleanseStreamDispatchOptions {
  /** 修复执行器 */
  executor: CleanseRepairExecutor;
  /** 并发上限（缺省 3） */
  maxConcurrency?: number;
  /** 所属轮次（进度事件携带，缺省 1） */
  round?: number;
  /** 中止信号（触发等同取消） */
  signal?: AbortSignal;
  /** 进度事件回调 */
  onProgress?: (event: CleanseProgressEvent) => void;
  /** 冲突回调（UI 可提示归属转交） */
  onConflict?: (conflict: CleanseOwnershipConflict) => void;
  /** 迟到诊断转交原代理的投递函数（不可用则等释放后重派） */
  followUp?: (worker: number, diagnostics: readonly CleanseDiagnostic[]) => Promise<boolean>;
}

/** 流式分发结果（在通用结算账目上补批次、冲突与未派发诊断） */
export interface CleanseStreamDispatchResult extends CleanseDispatchResult {
  /** 实际创建的批次（按创建顺序） */
  batches: CleanseRepairBatch[];
  /** 所有权冲突记录 */
  conflicts: CleanseOwnershipConflict[];
  /** 取消时仍未派发的诊断 */
  pending: CleanseDiagnostic[];
}

/** 流式分发入口契约 */
export interface CleanseStreamDispatcher {
  /** 喂入一批新到诊断（可多次调用，内部去重） */
  push(diagnostics: readonly CleanseDiagnostic[]): void;
  /** 分发控制器 */
  control: CleanseDispatchControl;
  /** 等待全部批次结算（取消/暂停语义见控制器） */
  done(): Promise<CleanseStreamDispatchResult>;
}
