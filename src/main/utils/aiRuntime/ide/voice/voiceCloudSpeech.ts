/**
 * 云端语音合成分流
 *
 * 口径：
 * - 仅 xAI 提供方走 /tts runner，返回音频字节供上层落盘；
 * - 其他提供方返回 null，继续沿用既有 OpenAI 兼容合成逻辑；
 * - 能力门控不通过时直接报错，不发起网络调用。
 */

import {
  assertVoiceCapability,
  resolveSpeechCapability,
  resolveXaiVoiceConfig,
  type XaiVoiceConfigInput,
} from './xaiVoiceConfig';
import {
  synthesizeXaiVoice,
  type XaiSpeechFormat,
  type XaiTtsResult,
} from './xaiTtsRunner';

/** 云端语音合成请求 */
export interface CloudVoiceSpeechRequest {
  /** 云端配置（提供方/地址/凭据） */
  config: XaiVoiceConfigInput;
  /** 待合成文本 */
  text: string;
  /** 音色 ID */
  voiceId?: string;
  /** 语速倍率 */
  speed?: number;
  /** 输出格式 */
  format?: XaiSpeechFormat;
  /** 合成语言 */
  language?: string;
  /** 采样率 */
  sampleRate?: number;
  /** 码率 */
  bitRate?: number;
}

/**
 * 按云端配置合成 xAI 语音
 *
 * @param request 合成请求
 * @returns xAI 合成结果；非 xAI 提供方返回 null
 */
export async function synthesizeXaiCloudSpeech(
  request: CloudVoiceSpeechRequest,
): Promise<XaiTtsResult | null> {
  const config = resolveXaiVoiceConfig(request.config);
  if (!config.isXai) {
    return null;
  }
  const capability = resolveSpeechCapability({
    api: config.speechApi,
    baseUrl: config.baseUrl,
    apiKey: config.apiKey,
  });
  assertVoiceCapability(capability, 'xAI 语音合成');
  return synthesizeXaiVoice(
    {
      text: request.text,
      ...(request.voiceId ? { voice: request.voiceId } : {}),
      ...(request.speed !== undefined ? { speed: request.speed } : {}),
      ...(request.format ? { format: request.format } : {}),
      ...(request.language ? { language: request.language } : {}),
      ...(request.sampleRate !== undefined
        ? { sampleRate: request.sampleRate }
        : {}),
      ...(request.bitRate !== undefined ? { bitRate: request.bitRate } : {}),
    },
    { baseUrl: config.baseUrl, apiKey: config.apiKey },
  );
}
