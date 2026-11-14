import type { GeoIpSettings } from '../settings/types';
import type { GeoIpSourceDescriptor } from './types';

/** 内置公开数据源 */
export const GEOIP_SOURCES: Record<string, GeoIpSourceDescriptor> = {
  'ip-location-db': {
    key: 'ip-location-db',
    label: 'IP Location DB（公共 CSV）',
    url: 'https://raw.githubusercontent.com/sapics/ip-location-db/main/geo-whois-asn-country/geo-whois-asn-country-ipv4.csv',
    direct: true,
    custom: false,
  },
  'dbip-lite': {
    key: 'dbip-lite',
    label: 'DB-IP Lite（公共 CSV）',
    url: 'https://raw.githubusercontent.com/sapics/ip-location-db/main/dbip-country-lite/dbip-country-lite-ipv4.csv',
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

/**
 * 列出内置公开源（供界面展示）
 * @returns 公开源列表
 */
export const listPublicGeoIpSources = (): GeoIpSourceDescriptor[] =>
  Object.values(GEOIP_SOURCES).filter((source) => !source.custom);
