import {
  ipv4ToNumber,
  ipv6ToHex,
} from '../../../main/utils/aria2/geoip/parser';

/**
 * 判断地址是否可用于 GeoIP 查询
 * @param value 地址文本
 * @returns 是否为合法 IPv4/IPv6
 */
export const isQueryableAddress = (value: string): boolean => {
  const trimmed = value.trim();
  if (!trimmed) {
    return false;
  }
  return ipv4ToNumber(trimmed) !== null || ipv6ToHex(trimmed) !== null;
};
