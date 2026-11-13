import type { StunProbeResult } from '../utils/stun';

/** STUN 样本（与探测结果一致） */
export type StunProbeSample = StunProbeResult;

/** 端口检查函数签名 */
export type PortCheckFn = (
  endpoint: string,
  externalIp: string,
  port: number,
  timeoutMs: number,
) => Promise<{
  reachability: 'unknown' | 'reachable' | 'unreachable';
  elapsedMs: number;
  error: string;
}>;

/** STUN 探测函数签名 */
export type StunProbeFn = (
  servers: string[],
  timeoutMs: number,
) => Promise<{
  samples: StunProbeSample[];
  failures: Array<{ server: string; error: string }>;
  elapsedMs: number;
}>;

/** 映射状态读取结果 */
export interface NatMappingStatusView {
  /** 客户端是否激活 */
  clientActive: boolean;
  /** 端口映射 */
  mappings: Record<number, boolean>;
  /** 最近错误 */
  lastError: string;
  /** 最近尝试时间 */
  lastAttemptAt: number;
  /** 实际网关 */
  gateway?: string;
  /** 实际 TTL */
  mappingTtl?: number;
  /** 实际协议 */
  preferredProtocol?: string;
}

/** 引擎端口信息 */
export interface NatEnginePorts {
  /** BT 监听端口 */
  btPort: number;
  /** DHT 监听端口 */
  dhtPort: number;
  /** 引擎是否运行 */
  engineRunning: boolean;
}
