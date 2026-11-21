/**
 * 本地 N-gram 预测共享类型：选项、补全、统计、边界与持久化快照。
 */

/** 快照版本 */
export const NGRAM_SNAPSHOT_VERSION = 1;

/** 默认词表上限 */
export const DEFAULT_MAX_VOCABULARY = 5_000;

/** 默认上下文条目上限 */
export const DEFAULT_MAX_CONTEXTS = 5_000;

/** 默认历史词上限 */
export const DEFAULT_MAX_HISTORY_WORDS = 64;

/** 默认最小置信度 */
export const DEFAULT_MIN_CONFIDENCE = 0.15;

/** 词表硬上限 */
export const HARD_MAX_VOCABULARY = 50_000;

/** 上下文硬上限 */
export const HARD_MAX_CONTEXTS = 50_000;

/** 历史词硬上限 */
export const HARD_MAX_HISTORY_WORDS = 4_096;

/** 最小置信度硬下界 */
export const HARD_MIN_CONFIDENCE = 0.01;

/** 最小置信度硬上界 */
export const HARD_MAX_CONFIDENCE = 1;

/** 预测器加载状态 */
export type NgramLoadStatus = 'missing' | 'loaded' | 'corrupt' | 'unsupported';

/** 预测器选项 */
export interface NgramPredictorOptions {
  /** 是否启用（默认关闭） */
  enabled?: boolean;
  /** 持久化文件路径（缺省时不落盘） */
  storePath?: string | null;
  /** 词表上限 */
  maxVocabulary?: number;
  /** 上下文条目上限 */
  maxContexts?: number;
  /** 历史词上限 */
  maxHistoryWords?: number;
  /** 最小置信度 */
  minConfidence?: number;
}

/** 生效边界 */
export interface NgramBounds {
  /** 词表上限 */
  maxVocabulary: number;
  /** 上下文条目上限 */
  maxContexts: number;
  /** 历史词上限 */
  maxHistoryWords: number;
}

/** 补全结果 */
export interface NgramCompletion {
  /** 完整候选词 */
  word: string;
  /** 去掉已输入前缀后的后缀 */
  suffix: string;
  /** 置信度 */
  confidence: number;
}

/** 预测器统计信息 */
export interface NgramPredictorStats {
  /** 是否启用 */
  enabled: boolean;
  /** 词表大小 */
  vocabularySize: number;
  /** 二元条目数 */
  bigramCount: number;
  /** 三元条目数 */
  trigramCount: number;
  /** 历史词数量 */
  historySize: number;
  /** 累计词数 */
  totalWords: number;
  /** 加载状态 */
  loadStatus: NgramLoadStatus;
}

/** 模型状态 */
export interface NgramModel {
  /** 一元词频 */
  unigrams: Map<string, number>;
  /** 二元计数 */
  bigrams: Map<string, Map<string, number>>;
  /** 三元计数 */
  trigrams: Map<string, Map<string, number>>;
  /** 历史词 */
  history: string[];
  /** 累计词数 */
  totalWords: number;
}

/**
 * 创建空模型。
 * @returns 空模型
 */
export function createNgramModel(): NgramModel {
  return {
    unigrams: new Map<string, number>(),
    bigrams: new Map<string, Map<string, number>>(),
    trigrams: new Map<string, Map<string, number>>(),
    history: [],
    totalWords: 0,
  };
}

/** 持久化快照结构 */
export interface NgramSnapshot {
  /** 快照版本 */
  version: number;
  /** 累计词数 */
  totalWords: number;
  /** 一元词频 */
  unigrams: Record<string, number>;
  /** 二元条目 [上下文词, 候选词, 次数] */
  bigrams: [string, string, number][];
  /** 三元条目 [上下文键, 候选词, 次数] */
  trigrams: [string, string, number][];
  /** 历史词 */
  history: string[];
}
