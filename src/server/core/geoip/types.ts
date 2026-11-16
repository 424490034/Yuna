import type {
  GeoIpLookupResult,
  GeoIpSettings,
  GeoIpStatus,
} from '../../../main/utils/aria2/settings/types';
import type {
  GeoIpDatabase,
  GeoIpDownloadResult,
  GeoIpSourceDescriptor,
} from '../../../main/utils/aria2/geoip/types';

export type {
  GeoIpDatabase,
  GeoIpDownloadResult,
  GeoIpLookupResult,
  GeoIpSettings,
  GeoIpSourceDescriptor,
  GeoIpStatus,
};

/** GeoIP 状态查询结果 */
export interface GeoIpStatusView extends GeoIpStatus {
  /** 本地数据库绝对路径 */
  dbPath: string;
}

/** GeoIP 服务依赖 */
export interface GeoIpServiceDeps {
  /** 数据库持久化路径 */
  dbPath: string;
  /** 读取 GeoIP 设置 */
  getSettings: () => GeoIpSettings;
  /** 写入 GeoIP 设置 */
  updateSettings?: (patch: Partial<GeoIpSettings>) => void;
  /** 下载实现，缺省复用桌面下载器 */
  download?: (url: string) => Promise<GeoIpDownloadResult>;
  /** 时钟 */
  now?: () => number;
}
