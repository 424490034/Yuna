import type { GeoIpSettings } from '../settings/types';
import type { GeoIpSourceDescriptor } from './types';

/** 内置公开数据源 */
export const GEOIP_SOURCES: Record<string, GeoIpSourceDescriptor> = {
  'ip-location-db': {
    key: 'ip-location-db',
    label: 'IP Location DB（公共 CSV）',
    url: 'https://github.com/sapics/ip-location-db/releases/download/latest/user-country-ipv4.csv',
    ipv6Url:
      'https://github.com/sapics/ip-location-db/releases/download/latest/user-country-ipv6.csv',
    format: 'csv',
    direct: true,
    custom: false,
  },
  'dbip-lite': {
    key: 'dbip-lite',
    label: 'DB-IP Lite（公共 CSV）',
    url: 'https://github.com/sapics/ip-location-db/releases/download/latest/dbip-country-ipv4.csv',
    ipv6Url:
      'https://github.com/sapics/ip-location-db/releases/download/latest/dbip-country-ipv6.csv',
    format: 'csv',
    direct: true,
    custom: false,
  },
  'dbip-mmdb': {
    key: 'dbip-mmdb',
    label: 'DB-IP Lite（公共 MMDB）',
    url: 'https://github.com/sapics/ip-location-db/releases/download/latest/dbip-country-ipv4.mmdb',
    ipv6Url:
      'https://github.com/sapics/ip-location-db/releases/download/latest/dbip-country-ipv6.mmdb',
    format: 'mmdb',
    direct: true,
    custom: false,
  },
  custom: {
    key: 'custom',
    label: '自定义地址',
    url: '',
    direct: true,
    custom: true,
  },
};

/**
 * 解析设置对应的下载地址
 * @param settings GeoIP 设置
 * @returns 下载地址，不可用时返回 null
 */
export const resolveGeoIpUrl = (settings: GeoIpSettings): string | null => {
  if (settings.source === 'custom') {
    return settings.customUrl.trim() || null;
  }
  return GEOIP_SOURCES[settings.source]?.url ?? null;
};

/** 解析需要下载的全部数据库地址 */
export const resolveGeoIpUrls = (settings: GeoIpSettings): string[] => {
  if (settings.source === 'custom') {
    const url = settings.customUrl.trim();
    return url ? [url] : [];
  }
  const source = GEOIP_SOURCES[settings.source];
  return [source?.url, source?.ipv6Url].filter(
    (url): url is string => Boolean(url),
  );
};

/**
 * 列出内置公开源（供界面展示）
 * @returns 公开源列表
 */
export const listPublicGeoIpSources = (): GeoIpSourceDescriptor[] =>
  Object.values(GEOIP_SOURCES).filter((source) => !source.custom);
