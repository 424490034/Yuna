/**
 * voiceSettingsCore - 语音设置读取核心（settings 自由域 voice）
 *
 * 口径：voice.stt* 为语音转写，voice.tts* / edge* / localTts* 为语音合成；
 * 路由与朗读宿主复用同一解析，保证本地/在线分流一致。
 */

import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';
import {
  normalizeVoiceSttSettings,
  type VoiceSttSettings,
} from '../../../../../shared/ide/voiceSttSettings';
import type { VoiceProfile } from '../../../../../shared/ide/voiceTtsSettings';
import {
  normalizeVoiceTtsSettings,
  resolveTtsProfile,
  type TtsEntryId,
  type TtsVoiceParams,
  type VoiceTtsEngine,
  type VoiceTtsSettings,
} from '../../../../../shared/ide/voiceTtsSettings';
import { TTS_RATE_ENV, TTS_VOICE_ENV } from './ttsSettingsCore';

export {
  DEFAULT_VOICE_STT_SETTINGS,
  LOCAL_STT_TIERS,
  VOICE_STT_LANGUAGES,
  normalizeLocalSttTier,
  normalizeVoiceSttLanguage,
  normalizeVoiceSttSettings,
  resolveVoiceSttLanguageCode,
  type LocalSttTier,
  type VoiceSttEngine,
  type VoiceSttLanguage,
  type VoiceSttSettings,
} from '../../../../../shared/ide/voiceSttSettings';

export {
  DEFAULT_EDGE_VOICE,
  DEFAULT_VOICE_TTS_ENGINE,
  DEFAULT_VOICE_TTS_SETTINGS,
  EDGE_TTS_VOICES,
  TTS_ENTRY_IDS,
  DEFAULT_TTS_VOLUME,
  DEFAULT_TTS_DUCK_GAIN,
  DEFAULT_TTS_CACHE_ENABLED,
  DEFAULT_TTS_CACHE_LIMIT_MB,
  TTS_CACHE_LIMIT_MIN_MB,
  TTS_CACHE_LIMIT_MAX_MB,
  normalizeTtsCacheEnabled,
  normalizeTtsCacheLimitMb,
  resolveTtsProfile,
  resolveTtsProfileWithVoiceProfile,
  mergeVoiceProfile,
  normalizeVoiceProfiles,
  normalizeVoiceBindings,
  hasTtsOverride,
  isTtsEntryId,
  normalizeTtsOverride,
  normalizeTtsOverrides,
  normalizeTtsVolume,
  normalizeTtsDuckGain,
  VOICE_TTS_ENGINES,
  normalizeEdgeVoice,
  normalizeLocalTtsModel,
  normalizeLocalTtsVoice,
  normalizeVoiceTtsEngine,
  normalizeVoiceTtsSettings,
  type TtsEntryId,
  type TtsOverride,
  type TtsOverrides,
  type TtsVoiceParams,
  type VoiceProfile,
  type VoiceProfileEngine,
  type VoiceTtsEngine,
  type VoiceTtsSettings,
} from '../../../../../shared/ide/voiceTtsSettings';

/** 解析入口生效的音色档案：explicitProfileId 优先于入口绑定；悬空（档案已删）返回 null */
export function resolveVoiceProfileForEntry(
  entry?: TtsEntryId,
  explicitProfileId?: string,
  input?: ResolveVoiceSettingsInput,
): VoiceProfile | null {
  const settings = resolveVoiceTtsSettings(input);
  const profileId = explicitProfileId || (entry ? settings.voiceBindings[entry] : undefined);
  if (!profileId) {
    return null;
  }
  return settings.voiceProfiles.find((profile) => profile.id === profileId) ?? null;
}

/** 解析输入（注入设置快照，测试可覆盖） */
export interface ResolveVoiceSettingsInput {
  /** 设置快照（缺省读进程级 IDE 设置存储） */
  settingsRoot?: Record<string, unknown>;
  /** 环境变量源（缺省 process.env；仅系统语音参数兜底使用） */
  env?: NodeJS.ProcessEnv;
}

/** 读取 IDE 设置快照（缺失或读取失败返回空对象） */
function readSettingsRoot(): Record<string, unknown> {
  try {
    const stored = getIdeYunaSettingsStore().get(
      StoreStorageKey.IdeYunaSettingsStore,
    ) as Record<string, unknown> | undefined;
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
      return {};
    }
    return stored;
  } catch {
    return {};
  }
}

/** 解析语音转写设置：读取 voice 域并归一化 */
export function resolveVoiceSttSettings(
  input?: ResolveVoiceSettingsInput,
): VoiceSttSettings {
  const root = input?.settingsRoot ?? readSettingsRoot();
  return normalizeVoiceSttSettings(root.voice);
}

/** 解析语音合成设置：读取 voice 域并归一化（旧 tts 域仅作系统音色/语速兜底） */
export function resolveVoiceTtsSettings(
  input?: ResolveVoiceSettingsInput,
): VoiceTtsSettings {
  const root = input?.settingsRoot ?? readSettingsRoot();
  return normalizeVoiceTtsSettings(root.voice, root.tts);
}

/** 解析流式朗读开关：读取 voice 域，默认关闭（不改变既有手动朗读行为） */
export function resolveStreamReadAloudEnabled(
  input?: ResolveVoiceSettingsInput,
): boolean {
  return resolveVoiceTtsSettings(input).streamReadAloud;
}

/** 解析避让增益（0-1）：把设置的百分比换算为播放增益 */
export function resolveTtsDuckGain(input?: ResolveVoiceSettingsInput): number {
  const percent = resolveVoiceTtsSettings(input).duckGain;
  return Math.max(0, Math.min(1, percent / 100));
}

/** 从环境变量读取语速（未设置/非法回落 null） */
function readEnvRate(env: NodeJS.ProcessEnv): number | null {
  const raw = env[TTS_RATE_ENV];
  if (raw === undefined || raw.trim() === '') {
    return null;
  }
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

/**
 * 解析指定入口的最终 TTS 参数：入口覆盖 > 全局 > 环境变量（仅系统语音参数）
 *
 * @param entry 调用入口（缺省使用全局）
 * @param input 设置快照与环境变量源（缺省读进程值）
 * @returns 合并后的完整参数
 */
export function resolveTtsProfileForEntry(
  entry?: TtsEntryId,
  input?: ResolveVoiceSettingsInput,
): TtsVoiceParams {
  const settings = resolveVoiceTtsSettings(input);
  const profile = resolveTtsProfile(settings, entry);
  const env = input?.env ?? process.env;
  /** 环境变量仅作为系统语音兜底：远端/本地引擎只认设置项 */
  if (profile.engine !== 'system') {
    return profile;
  }
  const systemVoice = profile.systemVoice || (env[TTS_VOICE_ENV] ?? '').trim();
  const rate = profile.rate ?? readEnvRate(env);
  return { ...profile, systemVoice, rate };
}

/** 解析当前朗读引擎（供运行时调度读取） */
export function resolveTtsEngine(input?: ResolveVoiceSettingsInput): VoiceTtsEngine {
  return resolveVoiceTtsSettings(input).ttsEngine;
}

/** 是否走本地识别引擎 */
export function isLocalSttEngine(settings: VoiceSttSettings): boolean {
  return settings.sttEngine === 'local';
}

/** 是否走 dsh 引擎（dsh 悬浮球同款 SenseVoice，模型与悬浮球语音共用） */
export function isDshSttEngine(settings: VoiceSttSettings): boolean {
  return settings.sttEngine === 'dsh';
}

/** 渲染映射：引擎下拉选项值 */
export const VOICE_STT_ENGINE_VALUES = ['local', 'cloud', 'dsh'] as const;

/** 渲染映射：本地模型档位下拉选项值 */
export const VOICE_STT_MODEL_VALUES = ['tiny', 'base', 'small'] as const;

/** 渲染映射：识别语言下拉选项值 */
export const VOICE_STT_LANGUAGE_VALUES = ['auto', 'zh', 'en'] as const;
