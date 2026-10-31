/**
 * voiceSettingsCore - 语音转写设置读取核心（settings 自由域 voice）
 *
 * 口径：voice.sttEngine / voice.sttLocalModel / voice.sttLanguage
 * stt 路由与后续 TTS 复用同一解析，保证本地/云端分流一致。
 */

import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';
import {
  normalizeVoiceSttSettings,
  type VoiceSttSettings,
} from '../../../../../shared/ide/voiceSttSettings';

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

/** 解析输入（注入设置快照，测试可覆盖） */
export interface ResolveVoiceSettingsInput {
  /** 设置快照（缺省读进程级 IDE 设置存储） */
  settingsRoot?: Record<string, unknown>;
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

/** 是否走本地识别引擎 */
export function isLocalSttEngine(settings: VoiceSttSettings): boolean {
  return settings.sttEngine === 'local';
}

/** 渲染映射：引擎下拉选项值 */
export const VOICE_STT_ENGINE_VALUES = ['local', 'cloud'] as const;

/** 渲染映射：本地模型档位下拉选项值 */
export const VOICE_STT_MODEL_VALUES = ['tiny', 'base', 'small'] as const;

/** 渲染映射：识别语言下拉选项值 */
export const VOICE_STT_LANGUAGE_VALUES = ['auto', 'zh', 'en'] as const;
