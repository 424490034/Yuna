import { DEFAULT_SPEED_LIMIT_SETTINGS } from './defaults';
import { normalizeProfile, normalizeTurtle } from './normalizePrimitives';
import { normalizeAuto } from './normalizeSpeedTest';
import type { SpeedLimitSettings } from './types';

export * from './normalizePrimitives';
export * from './normalizeSpeedTest';

/**
 * 归一化限速设置
 * @param raw 原始设置
 * @returns 限速设置
 */
export const normalizeSpeedLimitSettings = (
  raw: unknown,
): SpeedLimitSettings => {
  const input =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    base: normalizeProfile(input.base, DEFAULT_SPEED_LIMIT_SETTINGS.base),
    alt: normalizeProfile(input.alt, DEFAULT_SPEED_LIMIT_SETTINGS.alt),
    turtle: normalizeTurtle(input.turtle),
    auto: normalizeAuto(input.auto),
  };
};
