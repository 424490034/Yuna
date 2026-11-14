/** GeoIP 数据来源描述 */
export interface GeoIpSourceDescriptor {
  /** 来源键 */
  key: string;
  /** 展示名称 */
  label: string;
  /** 默认下载地址 */
  url: string;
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

/** 解析后的本地数据库 */
export interface GeoIpDatabase {
  /** 条目 */
  ranges: GeoIpRange[];
  /** 版本标识 */
  version: string;
  /** 数据来源 */
  source: string;
  /** 写入时间 */
  generatedAt: number;
}

/** 下载结果 */
export interface GeoIpDownloadResult {
  /** 原始文本 */
  text: string;
  /** 版本标识 */
  version: string;
  /** 字节数 */
  sizeBytes: number;
}

/** 解析结果 */
export interface GeoIpParseResult {
  /** 记录 */
  ranges: GeoIpRange[];
  /** 条目数 */
  count: number;
  /** 无法解析的行数 */
  skipped: number;
}
