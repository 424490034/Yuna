/**
 * TTS 缓存策略：读取语音合成设置中的缓存开关与容量上限。
 */

import { resolveVoiceTtsSettings } from './voiceSettingsCore';

/** 缓存策略 */
export interface TtsCachePolicy {
  /** 是否启用 */
  enabled: boolean;
  /** 容量上限（字节） */
  limitBytes: number;
}

/**
 * 读取当前缓存策略
 * @returns 缓存开关与容量上限
 */
export const resolveTtsCachePolicy = (): TtsCachePolicy => {
  const settings = resolveVoiceTtsSettings();
  return {
    enabled: settings.ttsCacheEnabled,
    limitBytes: settings.ttsCacheLimitMb * 1024 * 1024,
  };
};
