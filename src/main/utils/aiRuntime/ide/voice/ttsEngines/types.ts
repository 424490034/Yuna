/**
 * TTS 引擎公共契约
 *
 * 口径：
 * - 引擎只负责「一段文本 -> 播放完成」；
 * - 音色 / 语速 / 音量统一由调度层按入口解析后注入，引擎不再自行读取设置；
 * - 中断统一抛 TTS_ABORTED，调度层据此跳过回退；
 * - 其余失败由调度层记录 warn 并回退系统语音。
 */

import type { TtsEntryId, TtsVoiceParams } from '../../../../../../shared/ide/voiceTtsSettings';

/** 单段朗读调用参数（仅传输语义；语音参数由入口 profile 决定） */
export interface TtsSpeakOptions {
  /** 调用入口（决定使用哪份定制化配置） */
  entry?: TtsEntryId;
  /** 等待本段播放完成，并把失败抛给调用方 */
  awaitCompletion?: boolean;
  /** 朗读会话标识：新会话会丢弃旧会话尚未开始的待播片段 */
  sessionId?: string;
}

/** 单段朗读上下文 */
export interface TtsSpeakContext {
  /** 待朗读文本 */
  text: string;
  /** 已解析的 TTS 播放参数（引擎/音色/语速/音量） */
  profile: TtsVoiceParams;
  /** 调用参数（传输语义） */
  options?: TtsSpeakOptions;
}

/** 语音合成引擎 */
export interface TtsEngine {
  /** 朗读一段文本（播放完成后返回） */
  speak(context: TtsSpeakContext): Promise<void>;
  /** 中断当前播放 */
  stop(): void;
  /**
   * 预合成一段文本（不播放）：为下一段提前准备音频，消除段间等待合成的静默。
   * 未实现该能力的引擎由调度层直接跳过（保持串行行为）。
   */
  prepare?(context: TtsSpeakContext): Promise<void>;
  /** 丢弃全部预合成产物（换流/中断时调用，避免内存滞留） */
  discardPrepared?(): void;
}

/** 引擎错误码 */
export type TtsEngineErrorCode =
  | 'TTS_ABORTED'
  | 'EDGE_TTS_FAILED'
  | 'EDGE_TTS_TIMEOUT'
  | 'LOCAL_TTS_NOT_READY'
  | 'LOCAL_TTS_FAILED'
  | 'TTS_FILE_UNSUPPORTED';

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
