// info Tern 可选适配层：把真实探测、线路客户端、目标操作与会话组合为显式 API
// info Tern 始终保持可选，不进入默认引擎集合与回退链

import {
  probeTernCapability,
  type TernCapability,
  type TernProbeInput,
} from './browserTernCore';
import { TernOperations } from './browserTernOperationsCore';
import { TernSession } from './browserTernSessionCore';
import { TernWireClient, type TernWireClientOptions } from './browserTernWireCore';

export type { TernSession } from './browserTernSessionCore';
export type { TernOperations } from './browserTernOperationsCore';

/** Tern 线路解析结果 */
export interface TernWireResolution {
  /** Tern 能力快照 */
  capability: TernCapability;
  /** 未连接的线路客户端，仅在能力可用时存在 */
  client?: TernWireClient;
}

/** Tern 可选 API 解析入参 */
export interface TernBrowserApiInput
  extends TernProbeInput,
    Omit<TernWireClientOptions, 'socketPath'> {
  /** 默认目标操作超时（毫秒） */
  requestTimeoutMs?: number;
}

/** Tern 可选 API 解析结果 */
export interface TernBrowserApiResolution extends TernWireResolution {
  /** 目标操作客户端 */
  operations?: TernOperations;
  /** 目标会话 */
  session?: TernSession;
}

/** 显式解析 Tern 线路客户端；不可用时不建连、不改变默认引擎与回退 */
export async function resolveTernWireClient(
  input: TernProbeInput & Omit<TernWireClientOptions, 'socketPath'> = {},
): Promise<TernWireResolution> {
  /** 能力快照 */
  const capability = await probeTernCapability(input);
  /** 已探测到的套接字路径 */
  const { socketPath } = capability;
  if (!capability.available || !socketPath) {
    return { capability };
  }
  return {
    capability,
    client: new TernWireClient({
      socketPath,
      ...(input.connectTimeoutMs !== undefined ? { connectTimeoutMs: input.connectTimeoutMs } : {}),
      ...(input.requestTimeoutMs !== undefined ? { requestTimeoutMs: input.requestTimeoutMs } : {}),
      ...(input.maxFrameBytes !== undefined ? { maxFrameBytes: input.maxFrameBytes } : {}),
    }),
  };
}

/** 显式解析 Tern 操作与会话；不可用时不暴露任何 API */
export async function resolveTernBrowserApi(
  input: TernBrowserApiInput = {},
): Promise<TernBrowserApiResolution> {
  /** 线路解析结果 */
  const wire = await resolveTernWireClient(input);
  if (!wire.client) return { capability: wire.capability };
  /** 目标操作客户端 */
  const operations = new TernOperations({
    transport: wire.client,
    ...(input.requestTimeoutMs !== undefined ? { requestTimeoutMs: input.requestTimeoutMs } : {}),
  });
  /** 目标会话 */
  const session = new TernSession({ client: wire.client, operations });
  return { ...wire, operations, session };
}
