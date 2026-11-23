/** GeoIP 数据格式 */
export type GeoIpSourceFormat = 'csv' | 'mmdb';

/** GeoIP 数据来源描述 */
export interface GeoIpSourceDescriptor {
  /** 来源键 */
  key: string;
  /** 展示名称 */
  label: string;
  /** 默认下载地址 */
  url: string;
  /** IPv6 下载地址 */
  ipv6Url?: string;
  /** 数据格式 */
  format?: GeoIpSourceFormat;
  /** 是否支持直接下载 */
  direct: boolean;
  /** 是否允许自定义地址 */
  custom: boolean;
}

/** 单条 IP 段记录 */
export interface GeoIpRange {
  /** 起始 IPv4 数值 */
  start: number;
  /** 结束 IPv4 数值 */
  end: number;
  /** 国家代码 */
  countryCode: string;
}

/** IPv6 地址段 */
export interface GeoIpV6Range {
  /** 起始 IPv6 的 32 位十六进制 */
  start: string;
  /** 结束 IPv6 的 32 位十六进制 */
  end: string;
  /** 国家代码 */
  countryCode: string;
}

/** 可持久化的本地数据库 */
export interface GeoIpDatabase {
  /** IPv4 条目 */
  ranges: GeoIpRange[];
  /** IPv6 条目 */
  ranges6?: GeoIpV6Range[];
  /** 版本标识 */
  version: string;
  /** 数据来源 */
  source: string;
  /** 写入时间 */
  generatedAt: number;
  /** 数据格式 */
  format?: GeoIpSourceFormat;
  /** MMDB 原始数据的 base64 列表 */
  mmdb?: string[];
  /** MMDB 数据库类型 */
  databaseType?: string;
  /** MMDB 构建时间戳 */
  buildEpoch?: number;
  /** MMDB IP 版本 */
  ipVersion?: 4 | 6;
}

/** 下载结果 */
export interface GeoIpDownloadResult {
  /** 原始文本，MMDB 为空字符串 */
  text: string;
  /** 版本标识 */
  version: string;
  /** 字节数 */
  sizeBytes: number;
  /** MMDB 下载时的已解析数据库 */
  database?: GeoIpDatabase;
}

/** 解析结果 */
export interface GeoIpParseResult {
  /** IPv4 条目 */
  ranges: GeoIpRange[];
  /** IPv6 条目 */
  ranges6: GeoIpV6Range[];
  /** 条目数 */
  count: number;
  /** 无法解析的行数 */
  skipped: number;
}
