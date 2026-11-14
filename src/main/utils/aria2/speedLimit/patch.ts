import { DEFAULT_AUTO, DEFAULT_SPEED_LIMIT_SETTINGS } from './defaults';
import { normalizeClock, normalizeRate, normalizeSpeedLimitSettings } from './normalize';
import type {
  SpeedLimitSettings,
  SpeedLimitSettingsPatch,
} from './types';

/**
 * 应用限速设置补丁
 * @param current 当前设置
 * @param patch 补丁
 * @returns 最新设置
 */
export const applySpeedLimitPatch = (
  current: SpeedLimitSettings,
  patch: SpeedLimitSettingsPatch,
): SpeedLimitSettings => {
  const auto = patch.auto ?? {};
  return normalizeSpeedLimitSettings({
    ...current,
    ...patch,
    base: { ...current.base, ...(patch.base ?? {}) },
    alt: { ...current.alt, ...(patch.alt ?? {}) },
    auto: {
      ...current.auto,
      ...auto,
      schedule: { ...current.auto.schedule, ...(auto.schedule ?? {}) },
      videoApp: { ...current.auto.videoApp, ...(auto.videoApp ?? {}) },
      adaptive: {
        ...current.auto.adaptive,
        ...(auto.adaptive ?? {}),
        speedTest: {
          ...current.auto.adaptive.speedTest,
          ...(auto.adaptive?.speedTest ?? {}),
        },
      },
    },
  });
};

/**
 * 从旧版扁平键迁移限速设置
 * @param legacy 旧版键值
 * @returns 限速设置
 */
export const migrateLegacySpeedLimitSettings = (legacy: {
  enable?: unknown;
  start?: unknown;
  end?: unknown;
  downloadLimit?: unknown;
  uploadLimit?: unknown;
}): SpeedLimitSettings => {
  const schedule = {
    enabled: Boolean(legacy.enable),
    from: normalizeClock(legacy.start, '00:00'),
    to: normalizeClock(legacy.end, '07:00'),
    days: [] as number[],
  };
  const alt = {
    download: normalizeRate(
      legacy.downloadLimit,
      DEFAULT_SPEED_LIMIT_SETTINGS.alt.download,
    ),
    upload: normalizeRate(
      legacy.uploadLimit,
      DEFAULT_SPEED_LIMIT_SETTINGS.alt.upload,
    ),
  };
  return normalizeSpeedLimitSettings({
    ...DEFAULT_SPEED_LIMIT_SETTINGS,
    alt,
    turtle: schedule.enabled ? 'auto' : 'off',
    auto: { ...DEFAULT_AUTO, schedule },
  });
};
