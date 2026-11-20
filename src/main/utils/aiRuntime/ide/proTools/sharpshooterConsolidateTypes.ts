/**
 * sharpshooterConsolidateTypes — Sharpshooter 整理输入输出类型
 *
 * 定义整理选项、输入、统计与结果，供整理算法与其操作模块共用。
 */

import type {
  SharpshooterMemoryCandidate,
  SharpshooterMemoryEvent,
  SharpshooterMemoryRecord,
  SharpshooterMemoryState,
} from './sharpshooterMemoryTypes';

/** 整理选项 */
export interface SharpshooterConsolidateOptions {
  /** 当前时间（毫秒） */
  now?: number;
  /** 合并相似度阈值 */
  mergeThreshold?: number;
  /** 冲突相似度阈值 */
  conflictThreshold?: number;
  /** 最低置信度 */
  minConfidence?: number;
  /** 记忆配额 */
  maxMemories?: number;
  /** 历史上限 */
  maxHistory?: number;
}

/** 整理输入 */
export interface SharpshooterConsolidateInput {
  /** 已有记忆 */
  existing?: readonly SharpshooterMemoryRecord[];
  /** 已有历史 */
  history?: readonly SharpshooterMemoryEvent[];
  /** 候选记忆 */
  candidates: readonly SharpshooterMemoryCandidate[];
  /** 整理选项 */
  options?: SharpshooterConsolidateOptions;
}

/** 整理统计 */
export interface SharpshooterConsolidationStats {
  /** 新增数量 */
  added: number;
  /** 合并数量 */
  merged: number;
  /** 取代数量 */
  superseded: number;
  /** 拒绝数量 */
  rejected: number;
  /** 丢弃数量 */
  dropped: number;
}

/** 整理结果 */
export interface SharpshooterConsolidationResult {
  /** 整理后的状态 */
  state: SharpshooterMemoryState;
  /** 统计 */
  stats: SharpshooterConsolidationStats;
  /** 新增标识 */
  addedIds: string[];
  /** 合并标识 */
  mergedIds: string[];
  /** 被取代标识 */
  supersededIds: string[];
  /** 被拒绝标识 */
  rejectedIds: string[];
}
