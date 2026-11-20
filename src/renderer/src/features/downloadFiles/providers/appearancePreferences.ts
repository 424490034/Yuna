import {
  DEFAULT_DOWNLOAD_LOCALE,
  normalizeDownloadLocale,
} from '../../../../../shared/download/locales';
import type { ByteUnitMode } from '../utils/byteUnits';
import type { DateDisplayMode } from '../utils/dateDisplay';

/** 强调色 */
export type DownloadAccentColor = 'blue' | 'teal' | 'violet' | 'amber' | 'rose';

/** 主题模式 */
export type AppearanceThemeMode = 'auto' | 'light' | 'dark';

/** 解析后的明暗主题 */
export type ResolvedThemeScheme = 'light' | 'dark';

/** 下载中心外观偏好 */
export interface DownloadAppearancePreferences {
  /** 主题模式 */
  theme: AppearanceThemeMode;
  /** 解析后的明暗主题 */
  resolvedTheme: ResolvedThemeScheme;
  /** 减少动画 */
  reduceMotion: boolean;
  /** 速度特效 */
  speedEffect: boolean;
  /** 字节单位制 */
  byteUnits: ByteUnitMode;
  /** 日期显示模式 */
  dateDisplay: DateDisplayMode;
  /** 强调色 */
  accentColor: DownloadAccentColor;
}

/** 旧的本地外观配置键 */
export const LEGACY_APPEARANCE_STORAGE_KEY = 'download-center-appearance';

/** 旧的本地语言配置键 */
export const LEGACY_LANGUAGE_STORAGE_KEY = 'download-center-language';

/** 旧的本地应用设置键 */
export const LEGACY_SETTINGS_STORAGE_KEY = 'setting';

/** 外观迁移完成标记键 */
export const APPEARANCE_MIGRATION_MARKER =
  'download-center-appearance-migrated-v1';

/** 默认外观偏好 */
export const DEFAULT_DOWNLOAD_APPEARANCE: DownloadAppearancePreferences = {
  theme: 'auto',
  resolvedTheme: 'light',
  reduceMotion: false,
  speedEffect: false,
  byteUnits: 'binary',
  dateDisplay: 'absolute',
  accentColor: 'blue',
};

/** 本地存储读取接口 */
export interface AppearanceStorage {
  /** 读取键值 */
  getItem: (key: string) => string | null;
  /** 写入键值 */
  setItem?: (key: string, value: string) => void;
}

/** 迁移数据来源 */
export interface LegacyAppearance {
  /** 语言 */
  locale?: string;
  /** 主题模式 */
  theme?: AppearanceThemeMode;
  /** 减少动画 */
  reduceMotion?: boolean;
  /** 速度特效 */
  speedEffect?: boolean;
  /** 字节单位制 */
  byteUnits?: ByteUnitMode;
  /** 日期显示模式 */
  dateDisplay?: DateDisplayMode;
  /** 强调色 */
  accentColor?: DownloadAccentColor;
}

/**
 * 将原始值归一化为布尔
 * @param raw 原始值
 * @returns 布尔值
 */
export const toBoolean = (raw: unknown): boolean =>
  raw === true || raw === 'true' || raw === 1 || raw === '1';

/**
 * 归一化强调色
 * @param raw 原始值
 * @returns 强调色
 */
export const normalizeAccent = (raw: unknown): DownloadAccentColor =>
  ['blue', 'teal', 'violet', 'amber', 'rose'].includes(String(raw))
    ? (String(raw) as DownloadAccentColor)
    : 'blue';

/**
 * 归一化字节单位制
 * @param raw 原始值
 * @returns 字节单位制
 */
export const normalizeByteUnits = (raw: unknown): ByteUnitMode =>
  raw === 'decimal' ? 'decimal' : 'binary';

/**
 * 归一化日期显示模式
 * @param raw 原始值
 * @returns 日期显示模式
 */
export const normalizeDateDisplay = (raw: unknown): DateDisplayMode =>
  raw === 'relative' ? 'relative' : 'absolute';

/**
 * 归一化主题模式
 * @param raw 原始值
 * @returns 主题模式
 */
export const normalizeThemeMode = (raw: unknown): AppearanceThemeMode => {
  if (raw === 'light' || raw === 'dark') {
    return raw;
  }
  return 'auto';
};

/**
 * 按系统偏好解析明暗主题
 * @param mode 主题模式
 * @param systemDark 系统是否深色
 * @returns 明暗主题
 */
export const resolveThemeScheme = (
  mode: AppearanceThemeMode,
  systemDark: boolean,
): ResolvedThemeScheme => {
  if (mode === 'auto') {
    return systemDark ? 'dark' : 'light';
  }
  return mode;
};

/**
 * 从用户配置构建外观偏好
 * @param user 用户配置
 * @param systemDark 系统是否深色
 * @returns 外观偏好
 */
export const buildAppearancePreferences = (
  user: Record<string, unknown>,
  systemDark: boolean,
): DownloadAppearancePreferences => {
  const theme = normalizeThemeMode(user.theme);
  return {
    theme,
    resolvedTheme: resolveThemeScheme(theme, systemDark),
    reduceMotion: toBoolean(user['reduce-motion']),
    speedEffect: toBoolean(user['speed-effect']),
    byteUnits: normalizeByteUnits(user['byte-units']),
    dateDisplay: normalizeDateDisplay(user['date-display']),
    accentColor: normalizeAccent(user['accent-color']),
  };
};

/**
 * 解析旧版 JSON 配置
 * @param raw 原始字符串
 * @returns 对象或 null
 */
const parseJsonObject = (raw: string | null): Record<string, unknown> | null => {
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
};

/**
 * 按多个候选键读取首个有效值
 * @param source 来源对象
 * @param keys 候选键
 * @returns 首个非空值
 */
const readFirst = (
  source: Record<string, unknown>,
  keys: readonly string[],
): unknown => {
  for (const key of keys) {
    const value = source[key];
    if (value !== undefined && value !== null && value !== '') {
      return value;
    }
  }
  return undefined;
};

/**
 * 读取旧版本地外观配置
 * @param storage 本地存储
 * @returns 旧版外观配置
 */
export const readLegacyAppearance = (
  storage: AppearanceStorage | null,
): LegacyAppearance => {
  if (!storage) {
    return {};
  }
  const stored = parseJsonObject(
    storage.getItem(LEGACY_APPEARANCE_STORAGE_KEY),
  );
  const settings = parseJsonObject(
    storage.getItem(LEGACY_SETTINGS_STORAGE_KEY),
  );
  const person =
    settings && typeof settings.person === 'object'
      ? (settings.person as Record<string, unknown>)
      : {};
  const source = stored ?? {};
  const legacy: LegacyAppearance = {};

  const rawLocale =
    storage.getItem(LEGACY_LANGUAGE_STORAGE_KEY) ??
    readFirst(source, ['locale', 'language']);
  const locale = normalizeDownloadLocale(rawLocale);
  if (locale) {
    legacy.locale = locale;
  }

  const rawTheme = readFirst(source, ['theme', 'themeMode']) ?? person.theme;
  if (rawTheme !== undefined) {
    legacy.theme = normalizeThemeMode(rawTheme);
  }

  const rawReduceMotion = readFirst(source, [
    'reduceMotion',
    'reduce-motion',
  ]);
  if (rawReduceMotion !== undefined) {
    legacy.reduceMotion = toBoolean(rawReduceMotion);
  }

  const rawSpeedEffect = readFirst(source, ['speedEffect', 'speed-effect']);
  if (rawSpeedEffect !== undefined) {
    legacy.speedEffect = toBoolean(rawSpeedEffect);
  }

  const rawByteUnits = readFirst(source, ['byteUnits', 'byte-units']);
  if (rawByteUnits !== undefined) {
    legacy.byteUnits = normalizeByteUnits(rawByteUnits);
  }

  const rawDateDisplay = readFirst(source, ['dateDisplay', 'date-display']);
  if (rawDateDisplay !== undefined) {
    legacy.dateDisplay = normalizeDateDisplay(rawDateDisplay);
  }

  const rawAccent = readFirst(source, ['accentColor', 'accent-color']);
  if (rawAccent !== undefined) {
    legacy.accentColor = normalizeAccent(rawAccent);
  }

  return legacy;
};

/**
 * 判断是否已完成外观迁移
 * @param storage 本地存储
 * @returns 是否已迁移
 */
export const hasAppearanceMigrationMarker = (
  storage: AppearanceStorage | null,
): boolean =>
  storage?.getItem(APPEARANCE_MIGRATION_MARKER) === '1';

/**
 * 标记外观迁移已完成
 * @param storage 本地存储
 */
export const markAppearanceMigrated = (
  storage: AppearanceStorage | null,
): void => {
  storage?.setItem?.(APPEARANCE_MIGRATION_MARKER, '1');
};

/**
 * 构建旧版外观迁移更新
 * @param user 当前用户配置
 * @param legacy 旧版外观配置
 * @returns 需要写入的用户配置
 */
export const buildLegacyAppearanceUpdates = (
  user: Record<string, unknown>,
  legacy: LegacyAppearance,
): Record<string, unknown> => {
  const updates: Record<string, unknown> = {};
  if (legacy.locale && legacy.locale !== user.locale) {
    updates.locale = legacy.locale;
  }
  if (legacy.theme && legacy.theme !== normalizeThemeMode(user.theme)) {
    updates.theme = legacy.theme;
  }
  if (
    legacy.reduceMotion !== undefined &&
    legacy.reduceMotion !== toBoolean(user['reduce-motion'])
  ) {
    updates['reduce-motion'] = legacy.reduceMotion;
  }
  if (
    legacy.speedEffect !== undefined &&
    legacy.speedEffect !== toBoolean(user['speed-effect'])
  ) {
    updates['speed-effect'] = legacy.speedEffect;
  }
  if (
    legacy.byteUnits !== undefined &&
    legacy.byteUnits !== normalizeByteUnits(user['byte-units'])
  ) {
    updates['byte-units'] = legacy.byteUnits;
  }
  if (
    legacy.dateDisplay !== undefined &&
    legacy.dateDisplay !== normalizeDateDisplay(user['date-display'])
  ) {
    updates['date-display'] = legacy.dateDisplay;
  }
  if (
    legacy.accentColor !== undefined &&
    legacy.accentColor !== normalizeAccent(user['accent-color'])
  ) {
    updates['accent-color'] = legacy.accentColor;
  }
  return updates;
};

/** 默认语言导出，供迁移逻辑复用 */
export { DEFAULT_DOWNLOAD_LOCALE };
