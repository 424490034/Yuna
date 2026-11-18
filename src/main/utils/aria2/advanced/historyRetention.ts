/** 历史记录上限最小值，-1 表示不限制 */
export const MIN_HISTORY_LIMIT = -1;
/** 历史记录上限最大值 */
export const MAX_HISTORY_LIMIT = 1_000_000;

/** 历史记录上限校验结果 */
export interface HistoryRetentionValidation {
  /** 是否通过校验 */
  ok: boolean;
  /** 规范化后的上限 */
  value?: number;
  /** 失败原因 */
  error?: string;
}

/**
 * 校验 sqlite3 历史记录上限
 * 仅接受 -1 或 0 到 1,000,000 之间的整数
 * @param raw 原始值
 * @returns 校验结果
 */
export const validateHistoryLimit = (
  raw: unknown,
): HistoryRetentionValidation => {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return { ok: false, error: '历史记录上限必须为数字' };
  }
  if (!Number.isInteger(raw)) {
    return { ok: false, error: '历史记录上限必须为整数' };
  }
  if (raw < MIN_HISTORY_LIMIT || raw > MAX_HISTORY_LIMIT) {
    return {
      ok: false,
      error: `历史记录上限必须在 ${MIN_HISTORY_LIMIT} 到 ${MAX_HISTORY_LIMIT} 之间`,
    };
  }
  return { ok: true, value: raw };
};
