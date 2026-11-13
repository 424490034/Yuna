import {
  CURRENT_ARIA2_SETTINGS_VERSION,
  normalizeGeoIpSettings,
  normalizeNatSettings,
} from './schemas';
import type { Aria2SettingsDomains } from './types';

/** 迁移输入：兼容旧版扁平键与新域键 */
export interface RawSettingsInput {
  /** 设置版本元数据 */
  settings?: unknown;
  /** NAT 设置域 */
  nat?: unknown;
  /** GeoIP 设置域 */
  geoip?: unknown;
  /** 旧版 UPnP 开关 */
  'enable-upnp'?: unknown;
  /** 旧版节点地理位置开关 */
  'peer-geo-enable'?: unknown;
}

/** 读取版本号 */
const readVersion = (raw: RawSettingsInput): number => {
  const meta =
    raw.settings && typeof raw.settings === 'object'
      ? (raw.settings as Record<string, unknown>)
      : {};
  const version = Number(meta.version);
  return Number.isInteger(version) && version >= 0 ? version : 0;
};

/** 合并旧版扁平键到域对象，旧版开关优先以保留历史选择 */
const withLegacyKeys = (
  domain: unknown,
  legacyKey: string,
  legacyValue: unknown,
): Record<string, unknown> => {
  const base =
    domain && typeof domain === 'object'
      ? (domain as Record<string, unknown>)
      : {};
  if (typeof legacyValue !== 'boolean') {
    return base;
  }
  return { ...base, enabled: legacyValue, [legacyKey]: legacyValue };
};

/**
 * 迁移设置域到当前版本
 * 旧版 enable-upnp / peer-geo-enable 会被投影到 nat.enabled / geoip.enabled
 */
export const migrateAria2Settings = (
  raw: RawSettingsInput,
): Aria2SettingsDomains => {
  const natSource = withLegacyKeys(raw.nat, 'enable-upnp', raw['enable-upnp']);
  const geoIpSource = withLegacyKeys(
    raw.geoip,
    'peer-geo-enable',
    raw['peer-geo-enable'],
  );

  return {
    version: CURRENT_ARIA2_SETTINGS_VERSION,
    nat: normalizeNatSettings(natSource),
    geoip: normalizeGeoIpSettings(geoIpSource),
  };
};

/**
 * 判断迁移后是否需要写回
 * @param raw 原始设置
 * @returns 是否需要持久化
 */
export const needsSettingsMigration = (raw: RawSettingsInput): boolean => {
  if (readVersion(raw) !== CURRENT_ARIA2_SETTINGS_VERSION) {
    return true;
  }
  const migrated = migrateAria2Settings(raw);
  return (
    JSON.stringify(migrated.nat) !== JSON.stringify(raw.nat ?? {}) ||
    JSON.stringify(migrated.geoip) !== JSON.stringify(raw.geoip ?? {})
  );
};
