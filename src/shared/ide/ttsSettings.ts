// info IDE TTS 朗读设置契约（通用面板持久化域：tts）
// info 主进程与渲染层共用本文件，避免两侧形状漂移

/** TTS 朗读设置 */
export interface TtsSettings {
  /** 音色名（平台相关；空串=系统默认） */
  voice: string;
  /** 语速（-10~10 整数；null=未设置，走系统默认） */
  rate: number | null;
}

/** TTS 朗读设置默认值 */
export const DEFAULT_TTS_SETTINGS: TtsSettings = { voice: '', rate: null };

/** 语速取值下限 */
export const TTS_RATE_MIN = -10;

/** 语速取值上限 */
export const TTS_RATE_MAX = 10;

/** 归一化语速：非法值回落 null，区间外 clamp 为整数 */
export function normalizeTtsRate(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return null;
  }
  const rounded = Math.round(raw);
  return Math.min(TTS_RATE_MAX, Math.max(TTS_RATE_MIN, rounded));
}

/** 归一化音色名：非字符串回落空串，纯空白视为未设置 */
export function normalizeTtsVoice(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim() : '';
}

/** 归一化 TTS 设置：非法字段回落默认值 */
export function normalizeTtsSettings(raw?: unknown): TtsSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_TTS_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    voice: normalizeTtsVoice(obj.voice),
    rate: normalizeTtsRate(obj.rate),
  };
}
