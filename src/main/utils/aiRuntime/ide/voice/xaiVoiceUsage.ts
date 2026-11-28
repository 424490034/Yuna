/**
 * xAI 语音用量映射
 *
 * 口径：
 * - 转写按音频时长计费：优先取响应 usage.seconds，其次回退顶层 duration；
 * - token 字段缺失时按 0 计，不影响秒数上报；
 * - 秒数仅在有限非负时保留，避免格式化字符串污染用量统计。
 */

/** 语音用量（token + 音频秒数） */
export interface VoiceAudioUsage {
  /** 输入 token */
  input: number;
  /** 输出 token */
  output: number;
  /** 总 token */
  totalTokens: number;
  /** 计费音频秒数 */
  seconds?: number;
}

/** 读取非负有限数字（非法返回 undefined） */
function readNonNegative(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

/** 读取对象形态的用量记录（非法返回空对象） */
function readUsageRecord(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

/**
 * 映射 xAI 语音用量
 *
 * @param raw 原始 usage 字段
 * @returns 归一化用量（含可选的 seconds）
 */
export function mapXaiVoiceUsage(raw: unknown): VoiceAudioUsage {
  const usage = readUsageRecord(raw);
  const input = readNonNegative(usage.input_tokens) ?? 0;
  const output = readNonNegative(usage.output_tokens) ?? 0;
  const totalTokens = readNonNegative(usage.total_tokens) ?? input + output;
  const seconds = readNonNegative(usage.seconds);
  return {
    input,
    output,
    totalTokens,
    ...(seconds !== undefined ? { seconds } : {}),
  };
}

/**
 * 映射 xAI 转写用量：usage.seconds 优先，缺失时用音频时长兜底
 *
 * @param rawUsage 原始 usage 字段
 * @param duration 响应顶层音频时长
 * @returns 归一化用量（尽量补齐 seconds）
 */
export function mapXaiTranscriptionUsage(
  rawUsage: unknown,
  duration: unknown,
): VoiceAudioUsage {
  const usage = mapXaiVoiceUsage(rawUsage);
  if (usage.seconds !== undefined) {
    return usage;
  }
  const seconds = readNonNegative(duration);
  return seconds === undefined ? usage : { ...usage, seconds };
}
