// info IDE 语音转写设置契约（通用面板持久化域：voice）
// info 依赖契约：本地模型基建提供 LocalSttTier / DEFAULT_LOCAL_STT_TIER（未落地前此处同构声明）

/** 本地 Whisper 模型档位 */
export type LocalSttTier = 'tiny' | 'base' | 'small'

/** 可选的本地模型档位 */
export const LOCAL_STT_TIERS: readonly LocalSttTier[] = ['tiny', 'base', 'small']

/** 默认本地模型档位（依赖契约未落地时的兜底值） */
export const DEFAULT_LOCAL_STT_TIER: LocalSttTier = 'base'

/** 语音识别引擎：local=本地 Whisper，cloud=云端接口，dsh=dsh 悬浮球同款 SenseVoice 引擎 */
export type VoiceSttEngine = 'local' | 'cloud' | 'dsh'

/** 语音识别语言：auto=自动检测，zh=中文，en=英文 */
export type VoiceSttLanguage = 'auto' | 'zh' | 'en'

/** 语音转写设置（settings 自由域 voice） */
export interface VoiceSttSettings {
  /** 识别引擎 */
  sttEngine: VoiceSttEngine
  /** 本地模型档位 */
  sttLocalModel: LocalSttTier
  /** 识别语言 */
  sttLanguage: VoiceSttLanguage
}

/** 语音转写设置默认值 */
export const DEFAULT_VOICE_STT_SETTINGS: VoiceSttSettings = {
  sttEngine: 'local',
  sttLocalModel: DEFAULT_LOCAL_STT_TIER,
  sttLanguage: 'auto',
};

/** 可选的识别语言 */
export const VOICE_STT_LANGUAGES: readonly VoiceSttLanguage[] = ['auto', 'zh', 'en'];

/** 归一化本地模型档位：非法值回落默认档位 */
export function normalizeLocalSttTier(raw: unknown): LocalSttTier {
  return raw === 'tiny' || raw === 'base' || raw === 'small' ? raw : DEFAULT_LOCAL_STT_TIER;
}

/** 归一化识别语言：非法值回落自动检测 */
export function normalizeVoiceSttLanguage(raw: unknown): VoiceSttLanguage {
  return raw === 'zh' || raw === 'en' ? raw : 'auto';
}

/** 归一化语音转写设置：非法字段回落默认值 */
export function normalizeVoiceSttSettings(raw?: unknown): VoiceSttSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_VOICE_STT_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    sttEngine: obj.sttEngine === 'cloud' || obj.sttEngine === 'dsh' ? obj.sttEngine : 'local',
    sttLocalModel: normalizeLocalSttTier(obj.sttLocalModel),
    sttLanguage: normalizeVoiceSttLanguage(obj.sttLanguage),
  };
}

/** 解析本地推理语言：自动检测返回 undefined，其余返回语言代码 */
export function resolveVoiceSttLanguageCode(language: VoiceSttLanguage): string | undefined {
  return language === 'auto' ? undefined : language;
}
