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
}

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
    return { ip: value, country: '', countryCode: '', error: '非公网地址' };
  }
  const cached = geoCache.get(value);
  if (cached) {
    return cached;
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
      };
      geoCache.set(value, result);
      return result;
    }
    const result: PeerGeoInfo = {
      ip: value,
      country: data.country ?? '',
      countryCode: data.country_code ?? '',
      error: '',
    };
    geoCache.set(value, result);
    return result;
  } catch (error) {
    return {
      ip: value,
      country: '',
      countryCode: '',
      error: (error as Error).message,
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
