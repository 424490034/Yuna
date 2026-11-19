/**
 * 预测历史共享类型与常量：来源状态、摄取选项、来源结果与容量默认值。
 */

import type { NgramPredictor } from './ngramPredictCore';
import type { PredictHistoryCursorState } from './predictHistoryCursorCore';
import type { PredictHistorySource } from './predictHistoryParseCore';

/** 默认单文件读取字节上限 */
export const DEFAULT_HISTORY_MAX_FILE_BYTES = 4 * 1024 * 1024;

/** 默认单次读取行数上限 */
export const DEFAULT_HISTORY_MAX_LINES = 2_000;

/** 单文件读取字节硬上限 */
export const HARD_HISTORY_MAX_FILE_BYTES = 64 * 1024 * 1024;

/** 单次读取行数硬上限 */
export const HARD_HISTORY_MAX_LINES = 100_000;

/** 单条提示字符硬上限 */
export const HARD_HISTORY_PROMPT_CHARS = 100_000;

/** 历史来源状态 */
export type PredictHistorySourceStatus = 'ingested' | 'unchanged' | 'missing' | 'blocked' | 'error';

/** 单个来源的摄取结果 */
export interface PredictHistorySourceResult {
  /** 来源路径 */
  path: string;
  /** 处理状态 */
  status: PredictHistorySourceStatus;
  /** 新游标偏移 */
  offset: number;
  /** 当前文件大小 */
  size: number;
  /** 本次摄取提示数 */
  ingested: number;
  /** 本次忽略行数 */
  skipped: number;
}

/** 历史摄取选项 */
export interface PredictHistoryIngestOptions {
  /** 目标预测器 */
  predictor: NgramPredictor;
  /** 允许读取的根目录 */
  roots: string[];
  /** 历史来源列表 */
  sources: PredictHistorySource[];
  /** 游标文件路径（缺省不持久化） */
  cursorPath?: string | null;
  /** 单次读取字节上限 */
  maxFileBytes?: number;
  /** 单次读取行数上限 */
  maxLines?: number;
  /** 单条提示字符上限 */
  maxPromptChars?: number;
}

/** daemon 侧历史选项 */
export type PredictHistoryDaemonOptions = Omit<PredictHistoryIngestOptions, 'predictor'>;

/** 历史摄取结果 */
export interface PredictHistoryIngestResult {
  /** 本次摄取提示数 */
  ingested: number;
  /** 本次忽略行数 */
  skipped: number;
  /** 是否因容量上限留下未读内容 */
  truncated: boolean;
  /** 各来源结果 */
  sources: PredictHistorySourceResult[];
  /** 读取后的游标状态 */
  cursor: PredictHistoryCursorState;
}
