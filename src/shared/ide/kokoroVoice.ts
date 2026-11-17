// info Kokoro 本地神经语音的音色与语速契约
// info 设置面板与主进程合成引擎共用本文件，避免两侧音色清单漂移

/** Kokoro 音色规格 */
export interface KokoroVoiceSpec {
  /** 音色标识（Kokoro 官方命名） */
  id: string;
  /** 展示名称 */
  label: string;
}

/** 精选音色清单（覆盖美式/英式、女声/男声，默认音色排首位） */
export const KOKORO_VOICES: readonly KokoroVoiceSpec[] = [
  { id: 'af_heart', label: 'Heart · 美式女声' },
  { id: 'af_bella', label: 'Bella · 美式女声' },
  { id: 'af_nicole', label: 'Nicole · 美式女声' },
  { id: 'af_aoede', label: 'Aoede · 美式女声' },
  { id: 'af_kore', label: 'Kore · 美式女声' },
  { id: 'af_sarah', label: 'Sarah · 美式女声' },
  { id: 'am_michael', label: 'Michael · 美式男声' },
  { id: 'am_fenrir', label: 'Fenrir · 美式男声' },
  { id: 'am_puck', label: 'Puck · 美式男声' },
  { id: 'bf_emma', label: 'Emma · 英式女声' },
  { id: 'bm_george', label: 'George · 英式男声' },
  { id: 'bm_fable', label: 'Fable · 英式男声' },
];

/** 默认音色 */
export const DEFAULT_KOKORO_VOICE = 'af_heart';

/** Kokoro 语速下限（倍率） */
export const KOKORO_SPEED_MIN = 0.5;

/** Kokoro 语速上限（倍率） */
export const KOKORO_SPEED_MAX = 2;

/** 判断是否为已登记音色 */
function isKokoroVoice(value: string): boolean {
  return KOKORO_VOICES.some((voice) => voice.id === value);
}

/**
 * 解析音色标识：未知或空白回落默认音色
 * @param raw 原始音色值
 * @returns 可传给引擎的音色标识
 */
export function resolveKokoroVoice(raw: unknown): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  return value && isKokoroVoice(value) ? value : DEFAULT_KOKORO_VOICE;
}

/**
 * 将朗读语速（-10~10）映射为 Kokoro 倍率（0.5~2）
 * @param rate 朗读语速（null/undefined/0 表示不变速）
 * @returns 归一化后的语速倍率
 */
export function rateToKokoroSpeed(rate: number | null | undefined): number {
  if (rate === null || rate === undefined || !Number.isFinite(rate) || rate === 0) {
    return 1;
  }
  const clamped = Math.min(10, Math.max(-10, rate));
  const speed = clamped > 0 ? 1 + clamped / 10 : 1 / (1 - clamped / 10);
  return Math.min(KOKORO_SPEED_MAX, Math.max(KOKORO_SPEED_MIN, speed));
}
