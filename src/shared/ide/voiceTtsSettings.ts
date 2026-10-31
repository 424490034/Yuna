// info IDE 语音合成设置契约（通用面板持久化域：voice）
// info 主进程朗读调度与渲染层设置面板共用本文件，避免两侧形状漂移

import {
  DEFAULT_LOCAL_TTS_MODEL,
  LOCAL_TTS_MODELS,
  type LocalTtsModelId,
} from './localVoiceModels';

/** 语音合成引擎：system=系统语音，edge=Edge 在线神经语音，local=本地模型 */
export type VoiceTtsEngine = 'system' | 'edge' | 'local';

/** 可选的语音合成引擎 */
export const VOICE_TTS_ENGINES: readonly VoiceTtsEngine[] = ['system', 'edge', 'local'];

/** 默认语音合成引擎 */
export const DEFAULT_VOICE_TTS_ENGINE: VoiceTtsEngine = 'system';

/** 默认 Edge 在线音色 */
export const DEFAULT_EDGE_VOICE = 'zh-CN-XiaoxiaoNeural';

/** Edge 内置音色选项 */
export const EDGE_TTS_VOICES: readonly { value: string; label: string }[] = [
  { value: 'zh-CN-XiaoxiaoNeural', label: '晓晓 · zh-CN' },
  { value: 'zh-CN-YunxiNeural', label: '云希 · zh-CN' },
  { value: 'zh-CN-XiaoyiNeural', label: '晓伊 · zh-CN' },
  { value: 'en-US-AriaNeural', label: 'Aria · en-US' },
  { value: 'en-US-GuyNeural', label: 'Guy · en-US' },
];

/** 语音合成设置（settings 自由域 voice） */
export interface VoiceTtsSettings {
  /** 合成引擎 */
  ttsEngine: VoiceTtsEngine;
  /** Edge 在线音色 */
  edgeVoice: string;
  /** 本地合成模型 */
  localTtsModel: LocalTtsModelId;
  /** 本地模型音色（空串使用模型默认） */
  localTtsVoice: string;
}

/** 语音合成设置默认值 */
export const DEFAULT_VOICE_TTS_SETTINGS: VoiceTtsSettings = {
  ttsEngine: DEFAULT_VOICE_TTS_ENGINE,
  edgeVoice: DEFAULT_EDGE_VOICE,
  localTtsModel: DEFAULT_LOCAL_TTS_MODEL,
  localTtsVoice: '',
};

/** 归一化合成引擎：非法值回落系统语音 */
export function normalizeVoiceTtsEngine(raw: unknown): VoiceTtsEngine {
  return raw === 'edge' || raw === 'local' ? raw : DEFAULT_VOICE_TTS_ENGINE;
}

/** 归一化 Edge 音色：非字符串或空白回落默认音色 */
export function normalizeEdgeVoice(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  return value || DEFAULT_EDGE_VOICE;
}

/** 归一化本地合成模型：非法值回落默认模型 */
export function normalizeLocalTtsModel(raw: unknown): LocalTtsModelId {
  if (typeof raw === 'string' && Object.prototype.hasOwnProperty.call(LOCAL_TTS_MODELS, raw)) {
    return raw as LocalTtsModelId;
  }
  return DEFAULT_LOCAL_TTS_MODEL;
}

/** 归一化本地音色：非字符串回落空串（表示使用模型默认） */
export function normalizeLocalTtsVoice(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim() : '';
}

/** 归一化语音合成设置：非法字段逐项回落默认值 */
export function normalizeVoiceTtsSettings(raw?: unknown): VoiceTtsSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_VOICE_TTS_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    ttsEngine: normalizeVoiceTtsEngine(obj.ttsEngine),
    edgeVoice: normalizeEdgeVoice(obj.edgeVoice),
    localTtsModel: normalizeLocalTtsModel(obj.localTtsModel),
    localTtsVoice: normalizeLocalTtsVoice(obj.localTtsVoice),
  };
}
