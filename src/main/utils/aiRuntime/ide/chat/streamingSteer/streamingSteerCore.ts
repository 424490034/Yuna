/**
 * 流式期 steering（中止当次生成 + 保留已产出 + 下一步立即消费）
 *
 * 口径：
 * - 收到 steer 时中止当次生成，但**保留已产出正文**（不丢批次）；
 * - 已产出内容标记为「不完整」，避免被当作完整回答落库；
 * - steer 文本在下一步立即消费（不等到整轮结束）。
 */

/** 流式 steer 输入 */
export interface StreamingSteerInput {
  /** 已产出正文 */
  produced: string;
  /** 是否已中止 */
  aborted: boolean;
  /** 待消费的 steer 文本 */
  steerText: string;
}

/** 流式 steer 结论 */
export interface StreamingSteerOutcome {
  /** 保留的已产出正文 */
  keptText: string;
  /** 是否标记为不完整 */
  incomplete: boolean;
  /** 下一步需立即注入的 steer 文本 */
  nextStepSteer: string;
  /** 说明 */
  message: string;
}

/**
 * 解析流式 steer 处置
 *
 * @param input 处置输入
 * @returns 处置结论
 */
export function resolveStreamingSteer(input: StreamingSteerInput): StreamingSteerOutcome {
  const keptText = input.produced;
  const hasSteer = input.steerText.trim().length > 0;
  if (!hasSteer) {
    return {
      keptText,
      incomplete: input.aborted,
      nextStepSteer: '',
      message: input.aborted ? '已中止，保留已产出内容' : '无需纠偏',
    };
  }
  return {
    keptText,
    incomplete: true,
    nextStepSteer: input.steerText,
    message: input.aborted
      ? '已中止当次生成，保留已产出内容并标记不完整'
      : '收到纠偏，中止当次生成并保留已产出内容',
  };
}

/**
 * 标记不完整产出（供落库层使用）
 *
 * @param text 已产出正文
 * @param incomplete 是否不完整
 * @returns 带标记的正文
 */
export function markIncompleteOutput(text: string, incomplete: boolean): string {
  if (!incomplete || !text) {
    return text;
  }
  const marker = '\n\n[本次输出因纠偏被中止，以上为已产出部分]';
  return text.includes(marker) ? text : `${text}${marker}`;
}
