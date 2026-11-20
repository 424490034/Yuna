// info 语音讨论语音配置契约（STT + TTS 生效域：discussionVoice）
// info 主进程与渲染层共用本文件，避免两侧形状漂移

/** 语音讨论 STT 生效模式 */
export type DiscussionSttMode = 'local' | 'online';
/** 语音讨论在线 STT 协议 */
export type DiscussionSttProtocol = 'openai' | 'funasr';
/** 语音讨论 TTS 生效模式 */
export type DiscussionTtsMode = 'system' | 'local' | 'online';

/** 语音讨论 STT 生效配置 */
export interface DiscussionSttSettings {
  /** 生效模式 */
  mode: DiscussionSttMode;
  /** 在线协议 */
  protocol: DiscussionSttProtocol;
  /** 在线服务地址 */
  baseUrl: string;
  /** API Key */
  apiKey: string;
  /** 模型名 */
  model: string;
  /** 识别语言 */
  language: string;
}

/** 语音讨论 TTS 生效配置 */
export interface DiscussionTtsSettings {
  /** 生效模式 */
  mode: DiscussionTtsMode;
  /** 在线服务地址（OpenAI 兼容 /audio/speech） */
  baseUrl: string;
  /** API Key */
  apiKey: string;
  /** 模型名 */
  model: string;
  /** 音色 */
  voice: string;
  /** 语速 */
  speed: number;
}

/** 语音讨论语音配置聚合 */
export interface DiscussionVoiceSettings {
  /** STT 配置 */
  stt: DiscussionSttSettings;
  /** TTS 配置 */
  tts: DiscussionTtsSettings;
  /** 引导页是否已读 */
  guideSeen?: boolean;
}

/** 语音讨论 STT 默认配置 */
export const DEFAULT_DISCUSSION_STT_SETTINGS: DiscussionSttSettings = {
  mode: 'local', protocol: 'openai', baseUrl: '', apiKey: '', model: '', language: 'zh',
};

/** 语音讨论 TTS 默认配置 */
export const DEFAULT_DISCUSSION_TTS_SETTINGS: DiscussionTtsSettings = {
  mode: 'system', baseUrl: '', apiKey: '', model: '', voice: '', speed: 1,
};

/** 可选的 STT 在线协议 */
const DISCUSSION_STT_PROTOCOLS: readonly DiscussionSttProtocol[] = ['openai', 'funasr'];

/** 归一化 STT 在线协议：非法值回落 openai */
function normalizeDiscussionSttProtocol(raw: unknown): DiscussionSttProtocol {
  return DISCUSSION_STT_PROTOCOLS.includes(raw as DiscussionSttProtocol) ? (raw as DiscussionSttProtocol) : 'openai';
}

/** 归一化 STT 生效模式：非法值回落 local */
function normalizeDiscussionSttMode(raw: unknown): DiscussionSttMode {
  return raw === 'local' || raw === 'online' ? raw : 'local';
}

/** 归一化 TTS 生效模式：非法值回落 system */
function normalizeDiscussionTtsMode(raw: unknown): DiscussionTtsMode {
  return raw === 'system' || raw === 'local' || raw === 'online' ? raw : 'system';
}

/** 归一化字符串字段：非 string 回落空串 */
function normalizeDiscussionString(raw: unknown): string {
  return typeof raw === 'string' ? raw : '';
}

/** 归一化语速：非有限数字回落 1，并钳制 0.5~2 */
function normalizeDiscussionSpeed(raw: unknown): number {
  const speed = typeof raw === 'number' && Number.isFinite(raw) ? raw : 1;
  return Math.min(2, Math.max(0.5, speed));
}

/** 判断未知值是否为普通对象 */
function isDiscussionPlainObject(raw: unknown): raw is Record<string, unknown> {
  return Boolean(raw) && typeof raw === 'object' && !Array.isArray(raw);
}

/** 逐键规范化语音讨论语音配置（非法字段回落默认值） */
export function normalizeDiscussionVoiceSettings(raw?: unknown): DiscussionVoiceSettings {
  if (!isDiscussionPlainObject(raw)) {
    return { stt: { ...DEFAULT_DISCUSSION_STT_SETTINGS }, tts: { ...DEFAULT_DISCUSSION_TTS_SETTINGS }, guideSeen: false };
  }
  const obj = raw;
  const sttRaw = isDiscussionPlainObject(obj.stt) ? obj.stt : {};
  const ttsRaw = isDiscussionPlainObject(obj.tts) ? obj.tts : {};
  const stt: DiscussionSttSettings = {
    mode: normalizeDiscussionSttMode(sttRaw.mode),
    protocol: normalizeDiscussionSttProtocol(sttRaw.protocol),
    baseUrl: normalizeDiscussionString(sttRaw.baseUrl),
    apiKey: normalizeDiscussionString(sttRaw.apiKey),
    model: normalizeDiscussionString(sttRaw.model),
    language: typeof sttRaw.language === 'string' ? sttRaw.language : DEFAULT_DISCUSSION_STT_SETTINGS.language,
  };
  const tts: DiscussionTtsSettings = {
    mode: normalizeDiscussionTtsMode(ttsRaw.mode),
    baseUrl: normalizeDiscussionString(ttsRaw.baseUrl),
    apiKey: normalizeDiscussionString(ttsRaw.apiKey),
    model: normalizeDiscussionString(ttsRaw.model),
    voice: normalizeDiscussionString(ttsRaw.voice),
    speed: normalizeDiscussionSpeed(ttsRaw.speed),
  };
  return { stt, tts, guideSeen: Boolean(obj.guideSeen) };
}
