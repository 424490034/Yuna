/**
 * compactionSavingsCore — 压缩节省日志纯核心（WS-AC AC2）
 *
 * 职责：压缩发生时按「压缩前 - 压缩后 = 节省」的账目口径结构化记录
 * token 数 / 字符数 / 触发原因，并提供多轮压缩的账目累计（journal）。
 *
 * 零运行时依赖：不落盘、不依赖存储层，journal 由调用方持有；
 * 真实接线点在 chatRpc 的压缩落库臂（后续批次）。
 */

/** 压缩级别（与分隔线 / 压缩标记口径一致） */
export type CompactionSavingsLevel = 'summary' | 'fallback';

/** 压缩触发原因 */
export type CompactionSavingsTrigger =
  | 'manual'
  | 'auto-post-turn'
  | 'threshold'
  | 'overflow'
  | 'idle';

/** 单次压缩节省记录（账目自洽：前-后=节省，节省钳非负） */
export interface CompactionSavingsRecord {
  /** 压缩级别 */
  level: CompactionSavingsLevel;
  /** 压缩触发原因 */
  trigger: CompactionSavingsTrigger;
  /** 压缩前 token 估算 */
  tokensBefore: number;
  /** 压缩后 token 估算 */
  tokensAfter: number;
  /** 节省 token 数（钳非负） */
  savedTokens: number;
  /** 压缩前字符数（可缺省；缺省时记 0） */
  charsBefore: number;
  /** 压缩后字符数（可缺省；缺省时记 0） */
  charsAfter: number;
  /** 节省字符数（钳非负） */
  savedChars: number;
  /** 压缩发生时间戳（毫秒） */
  at: number;
}

/** 节省日志入参（字符数可缺省：无字符计量场景只记 token 账） */
export interface CompactionSavingsInput {
  /** 压缩级别 */
  level: CompactionSavingsLevel;
  /** 压缩触发原因 */
  trigger: CompactionSavingsTrigger;
  /** 压缩前 token 估算 */
  tokensBefore: number;
  /** 压缩后 token 估算 */
  tokensAfter: number;
  /** 压缩前字符数（可缺省） */
  charsBefore?: number;
  /** 压缩后字符数（可缺省） */
  charsAfter?: number;
  /** 压缩发生时间戳（毫秒） */
  at: number;
}

/** 多轮压缩账目（journal：逐条记录 + 累计值） */
export interface CompactionSavingsJournal {
  /** 逐条节省记录（时间正序） */
  records: CompactionSavingsRecord[];
  /** 累计节省 token 数 */
  totalSavedTokens: number;
  /** 累计节省字符数 */
  totalSavedChars: number;
}

/** 钳非负整数（账目口径：后值反超或非有限值记 0） */
function clampNonNegative(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.round(value));
}

/**
 * 构造单次压缩节省记录：节省值按「前-后」推导并钳非负，账目自洽。
 */
export function buildCompactionSavingsRecord(
  input: CompactionSavingsInput,
): CompactionSavingsRecord {
  const tokensBefore = clampNonNegative(input.tokensBefore);
  const tokensAfter = clampNonNegative(input.tokensAfter);
  const charsBefore = clampNonNegative(input.charsBefore);
  const charsAfter = clampNonNegative(input.charsAfter);
  return {
    level: input.level,
    trigger: input.trigger,
    tokensBefore,
    tokensAfter,
    savedTokens: Math.max(0, tokensBefore - tokensAfter),
    charsBefore,
    charsAfter,
    savedChars: Math.max(0, charsBefore - charsAfter),
    at: input.at,
  };
}

/**
 * 追加一条节省记录到账目（journal 不可变更新）：
 * 返回新 journal，累计值 = 旧累计 + 新记录节省值。
 */
export function applyCompactionSavings(
  journal: CompactionSavingsJournal | undefined,
  input: CompactionSavingsInput,
): CompactionSavingsJournal {
  const record = buildCompactionSavingsRecord(input);
  const records = [...(journal?.records ?? []), record];
  return {
    records,
    totalSavedTokens: (journal?.totalSavedTokens ?? 0) + record.savedTokens,
    totalSavedChars: (journal?.totalSavedChars ?? 0) + record.savedChars,
  };
}

/** 账目汇总（总节省 + 压缩次数 + 可读文案） */
export interface CompactionSavingsSummary {
  /** 已发生的压缩次数 */
  compactions: number;
  /** 累计节省 token 数 */
  totalSavedTokens: number;
  /** 累计节省字符数 */
  totalSavedChars: number;
  /** 可读汇总文案 */
  text: string;
}

/**
 * 汇总账目：输出总节省、压缩次数与可读文案（设置页 / 观测面板数据源）。
 */
export function summarizeCompactionSavings(
  journal: CompactionSavingsJournal,
): CompactionSavingsSummary {
  return {
    compactions: journal.records.length,
    totalSavedTokens: journal.totalSavedTokens,
    totalSavedChars: journal.totalSavedChars,
    text: `已压缩 ${journal.records.length} 次，累计节省 ${journal.totalSavedTokens} tokens / ${journal.totalSavedChars} 字符`,
  };
}
