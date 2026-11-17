/**
 * summaryCompletenessCore — 摘要输出完成度守卫核心。
 *
 * 摘要与交接共用同一判定：模型输出因长度上限结束（finishReason=length）时，
 * 正文可能缺失后半段，不能作为完整上下文落库或注入；空正文同样视为无产物。
 */

/** 摘要产物判定入参 */
export interface SummaryTextInput {
  /** 模型结束原因（网关归一后的 finishReason） */
  finishReason?: string;
  /** 已从输出块提取的正文 */
  text: string;
  /** 产物标签（用于失败说明） */
  label: string;
}

/** 摘要产物判定结论 */
export type SummaryTextOutcome =
  | { ok: true; text: string }
  | { ok: false; reason: 'truncated' | 'empty'; message: string };

/**
 * 判定摘要正文是否可用（纯函数）：
 * 长度上限截断一律拒绝，避免半截摘要被当成完整上下文；
 * 非空正文通过，空白正文判为空产物。
 */
export function resolveSummaryText(input: SummaryTextInput): SummaryTextOutcome {
  if (input.finishReason === 'length') {
    return {
      ok: false,
      reason: 'truncated',
      message: `${input.label}失败：模型输出因长度上限截断（finishReason: length），产物不可用`,
    };
  }
  // info 去除首尾空白后判定空产物
  const text = input.text.trim();
  if (!text) {
    return {
      ok: false,
      reason: 'empty',
      message: `${input.label}失败：模型未返回正文`,
    };
  }
  return { ok: true, text };
}
