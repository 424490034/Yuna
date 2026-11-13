import { networkInterfaces } from 'node:os';

/** 本机网络地址快照 */
export interface NetworkAddressSnapshot {
  /** 非回环地址列表 */
  addresses: string[];
  /** 地址指纹 */
  fingerprint: string;
}

/**
 * 读取本机网络地址快照
 * 地址变化可用于触发端口映射重绑定
 * @returns 网络地址快照
 */
export const getNetworkSnapshot = (): NetworkAddressSnapshot => {
  const addresses: string[] = [];
  const interfaces = networkInterfaces();
  Object.values(interfaces).forEach((entries) => {
    (entries ?? []).forEach((entry) => {
      if (entry.internal) {
        return;
      }
      addresses.push(entry.address);
    });
  });
  const sorted = [...new Set(addresses)].sort();
  return { addresses: sorted, fingerprint: sorted.join('|') };
};
