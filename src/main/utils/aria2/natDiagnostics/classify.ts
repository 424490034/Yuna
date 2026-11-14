import type { NatType } from '../settings/types';
import type { StunProbeSample } from './types';

/**
 * 基于 STUN 样本对 NAT 类型做尽力分类
 * 单次绑定探测无法可靠区分端口限制型与对称型，结果仅作诊断参考
 * @param samples STUN 样本
 * @param localAddresses 本机地址列表
 * @returns NAT 类型
 */
export const classifyNatType = (
  samples: StunProbeSample[],
  localAddresses: string[],
): NatType => {
  if (samples.length === 0) {
    return 'unknown';
  }

  const localSet = new Set(localAddresses.filter(Boolean));
  if (samples.some((sample) => localSet.has(sample.ip))) {
    return 'open';
  }

  const uniqueIps = new Set(samples.map((sample) => sample.ip));
  if (uniqueIps.size > 1) {
    return 'symmetric';
  }

  const uniquePorts = new Set(samples.map((sample) => sample.port));
  if (samples.length >= 2 && uniquePorts.size === 1) {
    return 'full-cone';
  }
  if (samples.length >= 2) {
    return 'restricted-cone';
  }
  return 'unknown';
};

/**
 * 生成 NAT 类型的中文展示文本
 * @param natType NAT 类型
 * @returns 展示文本
 */
export const describeNatType = (natType: NatType): string => {
  const labels: Record<NatType, string> = {
    unknown: '未知',
    open: '公网可达',
    'full-cone': '完全锥形 NAT',
    'restricted-cone': '受限锥形 NAT',
    'port-restricted-cone': '端口受限锥形 NAT',
    symmetric: '对称型 NAT',
  };
  return labels[natType];
};
