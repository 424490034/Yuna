import type { NatCapabilities } from './types';

/** NAT 能力声明，保持与桌面端一致的判定范围 */
export const NAT_CAPABILITIES: NatCapabilities = {
  /** 支持 UPnP 映射 */
  upnp: true,
  /** 支持 NAT-PMP 映射 */
  natpmp: true,
  /** 支持 PCP 映射 */
  pcp: true,
  /** 支持 STUN 探测 */
  stun: true,
  /** 支持端口可达性检查 */
  portReachability: true,
  /** 支持手动网关 */
  gatewayOverride: true,
  /** 支持映射 TTL */
  mappingTtl: true,
  /** TTL 允许范围（秒） */
  mappingTtlRange: { min: 1200, max: 7200 },
};
