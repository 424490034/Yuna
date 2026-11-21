/**
 * 本地 N-gram 预测核心：观察、补全、反馈、统计与原子持久化，默认关闭且全程本地。
 */

import { completeFromModel } from './ngramCompleteCore';
import { clampInt, countPairs } from './ngramCounterCore';
import { applyModelFeedback, observeIntoModel } from './ngramModelCore';
import {
  DEFAULT_MAX_CONTEXTS,
  DEFAULT_MAX_HISTORY_WORDS,
  DEFAULT_MAX_VOCABULARY,
  DEFAULT_MIN_CONFIDENCE,
  HARD_MAX_CONFIDENCE,
  HARD_MAX_CONTEXTS,
  HARD_MAX_HISTORY_WORDS,
  HARD_MAX_VOCABULARY,
  HARD_MIN_CONFIDENCE,
  createNgramModel,
  type NgramBounds,
  type NgramCompletion,
  type NgramLoadStatus,
  type NgramModel,
  type NgramPredictorOptions,
  type NgramPredictorStats,
} from './ngramPredictTypes';
import { applySnapshotToModel, loadSnapshot, writeSnapshot } from './ngramSnapshotCore';

export {
  DEFAULT_MAX_CONTEXTS,
  DEFAULT_MAX_HISTORY_WORDS,
  DEFAULT_MAX_VOCABULARY,
  DEFAULT_MIN_CONFIDENCE,
  NGRAM_SNAPSHOT_VERSION,
} from './ngramPredictTypes';
export type {
  NgramBounds,
  NgramCompletion,
  NgramLoadStatus,
  NgramPredictorOptions,
  NgramPredictorStats,
  NgramSnapshot,
} from './ngramPredictTypes';

/** 本地 N-gram 预测器 */
export class NgramPredictor {
  /** 加载状态 */
  readonly loadStatus: NgramLoadStatus;

  /** 是否启用 */
  private readonly enabledFlag: boolean;

  /** 持久化路径 */
  private readonly storePath: string | null;

  /** 生效边界 */
  private readonly bounds: NgramBounds;

  /** 最小置信度 */
  private readonly minConfidence: number;

  /** 模型状态 */
  private readonly model: NgramModel;

  /**
   * 创建预测器并从磁盘恢复。
   * @param options 预测器选项
   */
  constructor(options: NgramPredictorOptions = {}) {
    this.enabledFlag = options.enabled === true;
    this.storePath = options.storePath ?? null;
    this.bounds = {
      maxVocabulary: clampInt({
        value: options.maxVocabulary,
        fallback: DEFAULT_MAX_VOCABULARY,
        min: 1,
        max: HARD_MAX_VOCABULARY,
      }),
      maxContexts: clampInt({
        value: options.maxContexts,
        fallback: DEFAULT_MAX_CONTEXTS,
        min: 1,
        max: HARD_MAX_CONTEXTS,
      }),
      maxHistoryWords: clampInt({
        value: options.maxHistoryWords,
        fallback: DEFAULT_MAX_HISTORY_WORDS,
        min: 1,
        max: HARD_MAX_HISTORY_WORDS,
      }),
    };
    this.minConfidence = clampInt({
      value: options.minConfidence === undefined ? undefined : options.minConfidence * 100,
      fallback: Math.round(DEFAULT_MIN_CONFIDENCE * 100),
      min: Math.round(HARD_MIN_CONFIDENCE * 100),
      max: Math.round(HARD_MAX_CONFIDENCE * 100),
    }) / 100;
    this.model = createNgramModel();
    /** 加载结果 */
    const loaded = this.storePath ? loadSnapshot(this.storePath) : { status: 'missing' as const, snapshot: null };
    this.loadStatus = loaded.status;
    if (loaded.snapshot) {
      applySnapshotToModel(this.model, loaded.snapshot, this.bounds);
    }
  }

  /** 是否启用 */
  get enabled(): boolean {
    return this.enabledFlag;
  }

  /**
   * 观察一段真实文本并累积 n-gram 计数。
   * @param text 文本
   */
  observe(text: string): void {
    if (!this.enabledFlag) {
      return;
    }
    observeIntoModel(this.model, text, this.bounds);
  }

  /**
   * 根据上下文与前缀给出补全。
   * @param before 光标前的完整文本
   * @param prefix 当前已输入前缀
   * @returns 补全结果（低于阈值或禁用时为 null）
   */
  complete(before: string, prefix: string): NgramCompletion | null {
    if (!this.enabledFlag) {
      return null;
    }
    return completeFromModel(this.model, before, prefix, this.minConfidence);
  }

  /**
   * 根据接受或拒绝调整上下文计数。
   * @param before 光标前的完整文本
   * @param suggestion 建议的完整词
   * @param accepted 是否被接受
   */
  feedback(before: string, suggestion: string, accepted: boolean): void {
    if (!this.enabledFlag) {
      return;
    }
    applyModelFeedback(this.model, before, suggestion, accepted, this.bounds);
  }

  /**
   * 获取统计信息。
   * @returns 统计快照
   */
  getStats(): NgramPredictorStats {
    return {
      enabled: this.enabledFlag,
      vocabularySize: this.model.unigrams.size,
      bigramCount: countPairs(this.model.bigrams),
      trigramCount: countPairs(this.model.trigrams),
      historySize: this.model.history.length,
      totalWords: this.model.totalWords,
      loadStatus: this.loadStatus,
    };
  }

  /**
   * 原子写入持久化快照。
   */
  persist(): void {
    if (!this.enabledFlag || !this.storePath) {
      return;
    }
    writeSnapshot(this.storePath, this.model);
  }
}
