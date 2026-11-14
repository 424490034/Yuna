import axios from 'axios';

/** 节点地理位置信息 */
export interface PeerGeoInfo {
  /** 节点 IP */
  ip: string;
  /** 国家名称 */
  country: string;
  /** 国家代码 */
  countryCode: string;
  /** 错误信息 */
  error: string;
  /** 数据来源 */
  origin?: 'local' | 'remote' | 'none';
}

/** 本地 GeoIP 查询函数 */
export type LocalGeoResolver = (
  ip: string,
) => { countryCode: string; country?: string } | null;

/** 本地 GeoIP 解析器 */
let localResolver: LocalGeoResolver | null = null;
/** 是否允许外发公网 API（默认允许，由应用层按设置收紧） */
let remoteLookupAllowed = true;

/**
 * 注册本地 GeoIP 解析器
 * @param resolver 解析器，null 表示移除
 */
export const setPeerGeoLocalResolver = (
  resolver: LocalGeoResolver | null,
): void => {
  localResolver = resolver;
};

/**
 * 配置是否允许外发公网 API
 * @param allowed 是否允许
 */
export const setPeerGeoRemoteAllowed = (allowed: boolean): void => {
  remoteLookupAllowed = allowed;
};

/** 地理服务响应结构 */
interface GeoResponse {
  success?: boolean;
  country?: string;
  country_code?: string;
  message?: string;
}

/** 查询缓存 */
const geoCache = new Map<string, PeerGeoInfo>();

/**
 * 判断是否为可查询的公网 IP
 * @param ip IP 地址
 * @returns 是否公网地址
 */
export const isPublicPeerIp = (ip: string): boolean => {
  const value = ip.trim();
  if (!value) {
    return false;
  }
  if (
    value === '::1' ||
    value.startsWith('fe80:') ||
    value.startsWith('fc') ||
    value.startsWith('fd')
  ) {
    return false;
  }
  if (/^127\./.test(value) || /^10\./.test(value)) {
    return false;
  }
  if (/^192\.168\./.test(value) || /^169\.254\./.test(value)) {
    return false;
  }
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(value)) {
    return false;
  }
  return /^(\d{1,3}\.){3}\d{1,3}$/.test(value) || value.includes(':');
};

/**
 * 查询单个节点地理位置
 * @param ip 节点 IP
 * @returns 地理位置信息
 */
export const lookupPeerGeo = async (ip: string): Promise<PeerGeoInfo> => {
  const value = ip.trim();
  if (!isPublicPeerIp(value)) {
    return { ip: value, country: '', countryCode: '', error: '非公网地址', origin: 'none' };
  }
  const cached = geoCache.get(value);
  if (cached) {
    return cached;
  }

  // 优先使用本地 GeoIP 数据库，避免节点 IP 外发
  const local = localResolver?.(value);
  if (local?.countryCode) {
    const result: PeerGeoInfo = {
      ip: value,
      country: local.country ?? local.countryCode,
      countryCode: local.countryCode,
      error: '',
      origin: 'local',
    };
    geoCache.set(value, result);
    return result;
  }

  if (!remoteLookupAllowed) {
    return {
      ip: value,
      country: '',
      countryCode: '',
      error: '本地 GeoIP 未命中，且未启用公网查询',
      origin: 'none',
    };
  }

  try {
    const response = await axios.get(
      `https://ipwho.is/${encodeURIComponent(value)}`,
      { timeout: 5000 },
    );
    const data = response.data as GeoResponse;
    if (data.success === false) {
      const result: PeerGeoInfo = {
        ip: value,
        country: '',
        countryCode: '',
        error: data.message ?? '查询失败',
        origin: 'remote',
      };
      geoCache.set(value, result);
      return result;
    }
    const result: PeerGeoInfo = {
      ip: value,
      country: data.country ?? '',
      countryCode: data.country_code ?? '',
      error: '',
      origin: 'remote',
    };
    geoCache.set(value, result);
    return result;
  } catch (error) {
    return {
      ip: value,
      country: '',
      countryCode: '',
      error: (error as Error).message,
      origin: 'remote',
    };
  }
};

/**
 * 批量查询节点地理位置
 * @param ips IP 列表
 * @param concurrency 并发数量
 * @returns 查询结果
 */
export const lookupPeerGeoBatch = async (
  ips: string[],
  concurrency = 4,
): Promise<PeerGeoInfo[]> => {
  const unique = [...new Set(ips.map((ip) => ip.trim()).filter(Boolean))];
  const results: PeerGeoInfo[] = new Array(unique.length);
  const safeConcurrency = Math.max(1, concurrency);

  /** 按并发窗口查询 */
  const run = async (index: number): Promise<void> => {
    if (index >= unique.length) {
      return;
    }
    results[index] = await lookupPeerGeo(unique[index]);
    await run(index + safeConcurrency);
  };

  await Promise.all(
    Array.from(
      { length: Math.min(safeConcurrency, unique.length) },
      (_, index) => run(index),
    ),
  );
  return results;
};
