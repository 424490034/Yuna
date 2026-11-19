import { parseGeoIpDatabase } from '../../../main/utils/aria2/geoip/parser';
import { resolveGeoIpUrls } from '../../../main/utils/aria2/geoip/sources';
import type {
  GeoIpDatabase,
  GeoIpDownloadResult,
} from '../../../main/utils/aria2/geoip/types';
import type { GeoIpSettings } from './types';

/** GeoIP 更新依赖 */
export interface GeoIpUpdateDeps {
  /** 当前设置 */
  settings: GeoIpSettings;
  /** 下载实现 */
  download: (url: string) => Promise<GeoIpDownloadResult>;
  /** 时钟 */
  now: () => number;
}

/** GeoIP 更新结果 */
export interface GeoIpUpdateResult {
  /** 新数据库 */
  database: GeoIpDatabase;
  /** 数据库体积 */
  sizeBytes: number;
  /** 版本标识 */
  version: string;
}

/**
 * 下载并解析 GeoIP 数据库
 * 数据源解析与 CSV 解析复用桌面纯逻辑
 * @param deps 更新依赖
 * @returns 更新结果
 */
export const downloadGeoIpDatabaseForSettings = async (
  deps: GeoIpUpdateDeps,
): Promise<GeoIpUpdateResult> => {
  const { settings, download, now } = deps;
  const urls = resolveGeoIpUrls(settings);
  if (urls.length === 0) {
    throw new Error(
      settings.source === 'custom'
        ? '自定义源未配置下载地址'
        : '当前数据源不可用',
    );
  }

  const downloaded = await Promise.all(urls.map((url) => download(url)));
  const text = downloaded.map((item) => item.text).join('\n');
  const version = downloaded.map((item) => item.version).join('+');
  const parsed = parseGeoIpDatabase(text);
  if (parsed.count === 0) {
    throw new Error('数据库解析失败：未找到有效 IP 段');
  }

  return {
    database: {
      ranges: parsed.ranges,
      ranges6: parsed.ranges6,
      version,
      source: settings.source,
      generatedAt: now(),
    },
    sizeBytes: downloaded.reduce((total, item) => total + item.sizeBytes, 0),
    version,
  };
};
