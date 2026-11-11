/**
 * TTS 引擎公共契约
 *
 * 口径：
 * - 引擎只负责「一段文本 -> 播放完成」；
 * - 中断统一抛 TTS_ABORTED，调度层据此跳过回退；
 * - 其余失败由调度层记录 warn 并回退系统语音。
 */

import type { VoiceTtsSettings } from '../../../../../../shared/ide/voiceTtsSettings';

/** 单段朗读参数（音色 / 语速 / 音量 / 回退 / 等待完成） */
export interface TtsSpeakOptions {
  /** 音色名（平台或引擎相关；空值用默认） */
  voice?: string;
  /** 语速（-10 ~ 10，0 为默认） */
  rate?: number;
  /** 播放音量（0-100；缺省按引擎默认） */
  volume?: number;
  /** 远端引擎失败时是否回退系统语音（默认 true） */
  allowSystemFallback?: boolean;
  /** 等待本段播放完成，并把失败抛给调用方 */
  awaitCompletion?: boolean;
}

/** 单段朗读上下文 */
export interface TtsSpeakContext {
  /** 待朗读文本 */
  text: string;
  /** 显式参数（优先于设置） */
  options?: TtsSpeakOptions;
  /** 语音合成设置快照 */
  settings: VoiceTtsSettings;
}

/** 语音合成引擎 */
export interface TtsEngine {
  /** 朗读一段文本（播放完成后返回） */
  speak(context: TtsSpeakContext): Promise<void>;
  /** 中断当前播放 */
  stop(): void;
}

/** 引擎错误码 */
export type TtsEngineErrorCode =
  | 'TTS_ABORTED'
  | 'EDGE_TTS_FAILED'
  | 'EDGE_TTS_TIMEOUT'
  | 'LOCAL_TTS_NOT_READY'
  | 'LOCAL_TTS_FAILED';

/** 语音合成错误（携带可分类错误码） */
export class TtsEngineError extends Error {
  /** 错误码 */
  readonly code: TtsEngineErrorCode;

  constructor(code: TtsEngineErrorCode, message: string, cause?: unknown) {
    super(message);
    this.name = 'TtsEngineError';
    this.code = code;
    this.cause = cause;
  }
}

/** 判断是否为主动中断错误 */
export function isTtsAbortError(error: unknown): boolean {
  return error instanceof TtsEngineError && error.code === 'TTS_ABORTED';
}

/** 创建主动中断错误 */
export function createAbortError(): TtsEngineError {
  return new TtsEngineError('TTS_ABORTED', '朗读已中断');
}

/** 错误信息归一化 */
export function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
