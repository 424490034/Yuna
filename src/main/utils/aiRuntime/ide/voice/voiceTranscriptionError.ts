/**
 * 语音转写错误契约
 *
 * 口径：
 * - 入参缺失、文件不可读、格式不支持与云端禁用给出可直接照做的中文提示；
 * - 云端 xAI 能力禁用与调用失败沿用同一错误类型，便于界面统一展示。
 */

/** 转写失败码 */
export type VoiceTranscriptionErrorCode =
  | 'missing-audio'
  | 'audio-not-found'
  | 'unsupported-format'
  | 'audio-write-failed'
  | 'cloud-disabled'
  | 'cloud-failed';

/** 可直接展示的转写错误 */
export class VoiceTranscriptionError extends Error {
  /** 失败码 */
  readonly code: VoiceTranscriptionErrorCode;

  constructor(code: VoiceTranscriptionErrorCode, message: string) {
    super(message);
    this.name = 'VoiceTranscriptionError';
    this.code = code;
  }
}

/**
 * 把转写异常整理成可照做的提示
 *
 * @param error 原始异常
 * @returns 可展示提示
 */
export function describeVoiceTranscriptionError(error: unknown): string {
  if (error instanceof VoiceTranscriptionError) {
    return error.message;
  }
  const detail = error instanceof Error ? error.message : String(error);
  return `语音转写失败：${detail}。请确认音频文件可读；若使用本地模型，请先在设置中完成语音模型下载，或切换云端转写后重试。`;
}
