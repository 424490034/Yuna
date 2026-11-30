/**
 * xAI 语音配置与能力门控
 *
 * 口径：
 * - 仅当提供方指向 xAI（显式标识或 x.ai 主机）时启用专用 runner；
 * - 其余提供方保持既有 OpenAI 兼容链路，不改变现有声音入口；
 * - 转写/合成分别以 isTranscriptionApi / isSpeechApi 门控，缺少凭据或地址时明确禁用。
 */

/** xAI 语音转写模型标识 */
export const XAI_STT_MODEL_ID = 'grok-voice-transcribe-2.0';

/** xAI 语音合成模型标识（用于请求标签） */
export const XAI_TTS_MODEL_ID = 'grok-tts';

/** 默认音色 */
export const DEFAULT_XAI_VOICE_ID = 'eve';

/** 默认合成语言 */
export const DEFAULT_XAI_LANGUAGE = 'auto';

/** 默认采样率 */
export const DEFAULT_XAI_SAMPLE_RATE = 24_000;

/** 默认码率 */
export const DEFAULT_XAI_BIT_RATE = 128_000;

/** 单次合成文本上限 */
export const XAI_MAX_TEXT_LENGTH = 60_000;

/** 可转写的目录 API 标识 */
export const TRANSCRIPTION_APIS = ['openai-transcriptions', 'xai-stt'] as const;

/** 可转写 API 标识类型 */
export type TranscriptionApi = (typeof TRANSCRIPTION_APIS)[number];

/** 可合成的目录 API 标识 */
export const SPEECH_APIS = ['openai-speech', 'xai-tts'] as const;

/** 可合成 API 标识类型 */
export type SpeechApi = (typeof SPEECH_APIS)[number];

/** 判断目录 API 是否支持音频转写 */
export function isTranscriptionApi(
  api: string | undefined,
): api is TranscriptionApi {
  return api === 'openai-transcriptions' || api === 'xai-stt';
}

/** 判断目录 API 是否支持语音合成 */
export function isSpeechApi(api: string | undefined): api is SpeechApi {
  return api === 'openai-speech' || api === 'xai-tts';
}

/** 云端语音配置输入 */
export interface XaiVoiceConfigInput {
  /** 提供方标识 */
  provider?: unknown;
  /** 服务地址 */
  baseUrl?: unknown;
  /** 访问密钥 */
  apiKey?: unknown;
}

/** 归一化后的云端语音配置 */
export interface XaiVoiceConfig {
  /** 是否 xAI 提供方 */
  isXai: boolean;
  /** 归一化服务地址（含 /v1） */
  baseUrl: string;
  /** 访问密钥 */
  apiKey: string;
  /** 转写 API 标识 */
  transcriptionApi: TranscriptionApi;
  /** 合成 API 标识 */
  speechApi: SpeechApi;
}

/** 归一化提供方标识 */
function normalizeProvider(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

/** 归一化服务地址：去尾斜杠并补齐 /v1 */
function normalizeBaseUrl(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim().replace(/\/+$/, '') : '';
  if (!value) {
    return '';
  }
  return value.endsWith('/v1') ? value : `${value}/v1`;
}

/** 读取 URL 主机（非法地址返回空串） */
function readHost(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) {
    return '';
  }
  try {
    return new URL(value).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/** 判断提供方是否指向 xAI */
export function isXaiProvider(input: {
  provider?: unknown;
  baseUrl?: unknown;
}): boolean {
  const provider = normalizeProvider(input.provider);
  if (
    provider === 'xai' ||
    provider === 'grok' ||
    provider.startsWith('xai-') ||
    provider.startsWith('xai/')
  ) {
    return true;
  }
  const host = readHost(input.baseUrl);
  return host === 'x.ai' || host.endsWith('.x.ai');
}

/** 解析云端语音配置：xAI 走专用 API，其余保持 OpenAI 兼容 */
export function resolveXaiVoiceConfig(
  input: XaiVoiceConfigInput,
): XaiVoiceConfig {
  const isXai = isXaiProvider(input);
  return {
    isXai,
    baseUrl: normalizeBaseUrl(input.baseUrl),
    apiKey: typeof input.apiKey === 'string' ? input.apiKey.trim() : '',
    transcriptionApi: isXai ? 'xai-stt' : 'openai-transcriptions',
    speechApi: isXai ? 'xai-tts' : 'openai-speech',
  };
}

/** 语音能力判定码 */
export type VoiceCapabilityCode =
  | 'ok'
  | 'unsupported-api'
  | 'missing-credentials'
  | 'missing-base-url';

/** 语音能力门控结果 */
export interface VoiceCapability {
  /** 是否可用 */
  enabled: boolean;
  /** 判定码 */
  code: VoiceCapabilityCode;
  /** 目录 API 标识 */
  api: string;
}

/** 能力判定输入 */
export interface VoiceCapabilityInput {
  /** 目录 API 标识 */
  api: string;
  /** 服务地址 */
  baseUrl: string;
  /** 访问密钥 */
  apiKey: string;
}

/** 构建能力判定结果 */
function buildCapability(
  input: VoiceCapabilityInput,
  supported: boolean,
): VoiceCapability {
  if (!supported) {
    return { enabled: false, code: 'unsupported-api', api: input.api };
  }
  if (!input.baseUrl) {
    return { enabled: false, code: 'missing-base-url', api: input.api };
  }
  if (!input.apiKey) {
    return { enabled: false, code: 'missing-credentials', api: input.api };
  }
  return { enabled: true, code: 'ok', api: input.api };
}

/** 判定转写能力（isTranscriptionApi 门控） */
export function resolveTranscriptionCapability(
  input: VoiceCapabilityInput,
): VoiceCapability {
  return buildCapability(input, isTranscriptionApi(input.api));
}

/** 判定合成能力（isSpeechApi 门控） */
export function resolveSpeechCapability(
  input: VoiceCapabilityInput,
): VoiceCapability {
  return buildCapability(input, isSpeechApi(input.api));
}

/** 能力不可用异常（携带判定码） */
export class VoiceCapabilityError extends Error {
  /** 判定码 */
  readonly code: VoiceCapabilityCode;

  constructor(code: VoiceCapabilityCode, message: string) {
    super(message);
    this.name = 'VoiceCapabilityError';
    this.code = code;
  }
}

/** 断言能力可用，否则抛出明确禁用提示 */
export function assertVoiceCapability(
  capability: VoiceCapability,
  label: string,
): void {
  if (capability.enabled) {
    return;
  }
  if (capability.code === 'missing-credentials') {
    throw new VoiceCapabilityError(
      capability.code,
      `未配置 ${label} 凭据，请先在设置中完成账户配置后重试`,
    );
  }
  if (capability.code === 'missing-base-url') {
    throw new VoiceCapabilityError(
      capability.code,
      `未配置 ${label} 服务地址，请先在设置中填写接口地址后重试`,
    );
  }
  throw new VoiceCapabilityError(
    capability.code,
    `当前服务不支持 ${label}（API：${capability.api}）`,
  );
}
