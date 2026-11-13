/**
 * 语音输入公共定义：状态类型、端点参数、错误映射与音频编码。
 *
 * 与状态机分离，保持 hook 体量可控且便于单测。
 */

import type { SttLanguage } from '../../../../../../../shared/ide/sttSettings';
import type { SttSubmitTrigger } from '../../../../../../../shared/ide/sttSubmitTrigger';
import { VOICE_FRAME_MS } from './voiceAudioCapture';

/** 语音输入状态 */
export type VoiceConversationStatus =
  | 'idle'
  | 'requesting'
  | 'recording'
  | 'transcribing'
  | 'sending';

/** 语音输入错误（key 为 i18n 键，detail 为服务端补充信息） */
export interface VoiceConversationError {
  /** i18n 文案键 */
  key: string;
  /** 补充细节（可选） */
  detail?: string;
}

/** 状态机入参 */
export interface UseVoiceConversationParams {
  /** 识别语言设置 */
  language: SttLanguage;
  /** 转写提交策略 */
  submitTrigger: SttSubmitTrigger;
  /** 策略判定为提交时的回调 */
  onTranscript: (text: string) => void | Promise<void>;
  /** 策略判定为填入草稿时的回调 */
  onInsert: (text: string) => void | Promise<void>;
}

/** 端点检测配置：20ms 帧、900ms 静音结束、300ms 最短语音 */
export const ENDPOINT_OPTIONS = {
  frameMs: VOICE_FRAME_MS,
  silenceMs: 900,
  minSpeechMs: 300,
  speechThreshold: 0.03,
  silenceThreshold: 0.015,
  adaptiveThreshold: true,
} as const;

/** 服务端错误细节最大长度 */
const ERROR_DETAIL_MAX = 200;

/** 请求失败形状（axios 错误体） */
interface RequestFailureShape {
  response?: {
    status?: number;
    data?: { message?: unknown };
  };
}

/** 录音设备错误 → 可读提示键 */
export function mapMediaError(error: unknown): VoiceConversationError {
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return { key: 'app.voiceErrPermission' };
  }
  if (
    name === 'NotFoundError' ||
    name === 'DevicesNotFoundError' ||
    name === 'OverconstrainedError'
  ) {
    return { key: 'app.voiceErrNoDevice' };
  }
  return { key: 'app.voiceErrUnavailable' };
}

/** 转写错误 → 可读提示键（401/密钥缺失单独归类） */
export function mapTranscribeError(error: unknown): VoiceConversationError {
  const failure = (error ?? {}) as RequestFailureShape;
  const status = typeof failure.response?.status === 'number' ? failure.response.status : undefined;
  const rawMessage = failure.response?.data?.message;
  const message =
    typeof rawMessage === 'string' ? rawMessage : error instanceof Error ? error.message : '';
  if (status === 401 || /401|unauthorized|api\s*key/i.test(message)) {
    return { key: 'app.voiceErrAuth' };
  }
  const detail = message.trim().slice(0, ERROR_DETAIL_MAX);
  return detail
    ? { key: 'app.voiceErrTranscribe', detail }
    : { key: 'app.voiceErrTranscribe' };
}

/** 音频 Blob → base64（去掉 data: 前缀） */
export function readBlobAsBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('read-blob-failed'));
    reader.readAsDataURL(blob);
  });
}
