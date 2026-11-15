/** GeoIP 数据来源描述 */
export interface GeoIpSourceDescriptor {
  /** ��Դ�� */
  key: string;
  /** չʾ���� */
  label: string;
  /** Ĭ�����ص�ַ */
  url: string;
  /** IPv6 ���ص�ַ */
  ipv6Url?: string;
  /** �Ƿ�֧��ֱ������ */
  direct: boolean;
  /** �Ƿ������Զ����ַ */
  custom: boolean;
}

/** 单条 IP 段记录 */
export interface GeoIpRange {
  /** ��ʼ IPv4 ��ֵ */
  start: number;
  /** ���� IPv4 ��ֵ */
  end: number;
  /** ���Ҵ��� */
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

/** ������ı������ݿ� */
export interface GeoIpDatabase {
  /** ��Ŀ */
  ranges: GeoIpRange[];
  /** IPv6 条目 */
  ranges6?: GeoIpV6Range[];
  /** �汾��ʶ */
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
  /** ��¼ */
  ranges: GeoIpRange[];
  /** IPv6 条目 */
  ranges6: GeoIpV6Range[];
  /** ��Ŀ�� */
  count: number;
  /** 无法解析的行数 */
  skipped: number;
}
