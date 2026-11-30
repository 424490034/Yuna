/**
 * xAI 语音合成 runner
 *
 * 口径：
 * - POST /tts 返回原始音频字节，按请求格式标记 MIME；
 * - speed 原样透传（取值范围由服务端校验）；
 * - pcm/wav 或非默认采样率/码率时附带 output_format；
 * - 合成接口不回报 token 用量，用量统一以零值占位。
 */

import {
  DEFAULT_XAI_BIT_RATE,
  DEFAULT_XAI_LANGUAGE,
  DEFAULT_XAI_SAMPLE_RATE,
  DEFAULT_XAI_VOICE_ID,
  XAI_MAX_TEXT_LENGTH,
} from './xaiVoiceConfig';
import { XaiVoiceError } from './xaiVoiceErrors';
import { mapXaiVoiceUsage, type VoiceAudioUsage } from './xaiVoiceUsage';

/** 支持的输出格式 */
export const XAI_SPEECH_FORMATS = ['mp3', 'wav', 'pcm'] as const;

/** 输出格式类型 */
export type XaiSpeechFormat = (typeof XAI_SPEECH_FORMATS)[number];

/** 格式到 MIME 的映射 */
const SPEECH_MIME_BY_FORMAT: Readonly<Record<XaiSpeechFormat, string>> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  pcm: 'audio/pcm',
};

/** 合成请求 */
export interface XaiTtsRequest {
  /** 待合成文本 */
  text: string;
  /** 音色 ID（缺省 eve） */
  voice?: string;
  /** 合成语言（缺省 auto） */
  language?: string;
  /** 输出格式（缺省 mp3） */
  format?: XaiSpeechFormat;
  /** 语速倍率 */
  speed?: number;
  /** 采样率 */
  sampleRate?: number;
  /** 码率（mp3） */
  bitRate?: number;
  /** 取消信号 */
  signal?: AbortSignal;
}

/** 合成选项 */
export interface XaiTtsOptions {
  /** 归一化服务地址（含 /v1） */
  baseUrl: string;
  /** 访问密钥 */
  apiKey: string;
  /** fetch 实现（测试注入） */
  fetchImpl?: typeof fetch;
  /** 超时毫秒 */
  timeoutMs?: number;
}

/** 合成结果 */
export interface XaiTtsResult {
  /** 音频字节 */
  audio: Uint8Array;
  /** MIME 类型 */
  mimeType: string;
  /** 输出格式 */
  format: XaiSpeechFormat;
  /** 归一化用量 */
  usage: VoiceAudioUsage;
}

/** 缺省请求超时 */
const DEFAULT_TIMEOUT_MS = 60_000;

/** 构建合成请求体 */
function buildPayload(request: XaiTtsRequest): Record<string, unknown> {
  const format = request.format ?? 'mp3';
  if (!XAI_SPEECH_FORMATS.includes(format)) {
    throw new XaiVoiceError(
      'invalid-request',
      `xAI 语音合成不支持 ${String(format)} 格式，请改用 mp3/wav/pcm`,
    );
  }
  const text = request.text.trim();
  if (!text) {
    throw new XaiVoiceError('invalid-request', '合成文本为空');
  }
  if (text.length > XAI_MAX_TEXT_LENGTH) {
    throw new XaiVoiceError(
      'invalid-request',
      `合成文本超过 ${XAI_MAX_TEXT_LENGTH} 字符上限`,
    );
  }
  const sampleRate = request.sampleRate ?? DEFAULT_XAI_SAMPLE_RATE;
  const bitRate = request.bitRate ?? DEFAULT_XAI_BIT_RATE;
  const payload: Record<string, unknown> = {
    text,
    voice_id: request.voice?.trim() || DEFAULT_XAI_VOICE_ID,
    language: request.language?.trim() || DEFAULT_XAI_LANGUAGE,
  };
  if (request.speed !== undefined) {
    payload.speed = request.speed;
  }
  const codecOverridden = format !== 'mp3';
  const sampleRateOverridden = sampleRate !== DEFAULT_XAI_SAMPLE_RATE;
  const bitRateOverridden =
    format === 'mp3' && bitRate !== DEFAULT_XAI_BIT_RATE;
  if (codecOverridden || sampleRateOverridden || bitRateOverridden) {
    const outputFormat: Record<string, unknown> = { codec: format };
    if (sampleRate > 0) {
      outputFormat.sample_rate = sampleRate;
    }
    if (format === 'mp3' && bitRate > 0) {
      outputFormat.bit_rate = bitRate;
    }
    payload.output_format = outputFormat;
  }
  return payload;
}

/**
 * 调用 xAI 语音合成接口
 *
 * @param request 合成请求
 * @param options 服务地址与凭据
 * @returns 音频字节、格式与用量
 */
export async function synthesizeXaiVoice(
  request: XaiTtsRequest,
  options: XaiTtsOptions,
): Promise<XaiTtsResult> {
  const format = request.format ?? 'mp3';
  const payload = buildPayload(request);
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutSignal = AbortSignal.timeout(
    options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  );
  const signal = request.signal
    ? AbortSignal.any([request.signal, timeoutSignal])
    : timeoutSignal;
  const response = await fetchImpl(`${options.baseUrl.replace(/\/+$/, '')}/tts`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${options.apiKey}`,
      'Content-Type': 'application/json',
      Accept: SPEECH_MIME_BY_FORMAT[format],
    },
    body: JSON.stringify(payload),
    signal,
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new XaiVoiceError(
      'http-error',
      `xAI 语音合成失败（${response.status}）：${detail.slice(0, 300)}`,
      response.status,
    );
  }
  const audio = new Uint8Array(await response.arrayBuffer());
  return {
    audio,
    mimeType: SPEECH_MIME_BY_FORMAT[format],
    format,
    usage: mapXaiVoiceUsage(undefined),
  };
}
