// info Browser Relay 端点策略：优先动态发现端点，缺失或不可达时回退旧固定端口
// info 启动也按动态端口优先、旧端口兜底，保证动态失败时旧 relay 仍可用

import { readRelayDiscovery, type RelayDiscoveryInfo } from './nativeHost';

/** relay 连接通道 */
export type RelayEndpointTransport = 'native' | 'legacy-websocket';

/** 一个可探测的 relay 端点 */
export interface RelayEndpointTarget {
  /** HTTP 端点地址 */
  url: string;
  /** 监听端口 */
  port: number;
  /** 通道类型 */
  transport: RelayEndpointTransport;
  /** 发现文件令牌（仅动态端点） */
  token?: string;
  /** 发现文件信息（仅动态端点） */
  discovery?: RelayDiscoveryInfo;
}

/** 一次 HTTP 探活结果 */
export interface RelayEndpointResponse {
  /** HTTP 状态码 */
  status: number;
  /** 响应体 */
  body: unknown;
}

/** 启动后的 relay 服务句柄 */
export interface RelayStartedServer {
  /** 实际监听端口 */
  port: number;
  /** 停止服务 */
  stop: () => void;
}

/** 启动回退结果 */
export interface RelayStartResult {
  /** 服务句柄 */
  server: RelayStartedServer;
  /** 实际端口 */
  port: number;
  /** 使用的通道 */
  transport: RelayEndpointTransport;
}

/** 读取错误文案 */
function readErrorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 解析旧固定端点 */
function legacyTarget(legacyUrl: string): RelayEndpointTarget {
  const url = new URL(legacyUrl);
  const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
  return {
    url: `http://${url.hostname}:${port}`,
    port,
    transport: 'legacy-websocket',
  };
}

/** 解析可探测端点顺序：动态发现优先，旧固定端口兜底 */
export async function resolveRelayEndpointTargets(input: {
  discoveryPath: string;
  legacyUrl: string;
  now?: () => number;
  isProcessAlive?: (pid: number) => boolean;
}): Promise<RelayEndpointTarget[]> {
  const legacy = legacyTarget(input.legacyUrl);
  const discovery = await readRelayDiscovery({
    targetPath: input.discoveryPath,
    now: input.now,
    isProcessAlive: input.isProcessAlive,
  });
  if (!discovery.ok || !discovery.info) {
    return [legacy];
  }
  const dynamic: RelayEndpointTarget = {
    url: `http://127.0.0.1:${discovery.info.port}`,
    port: discovery.info.port,
    transport: 'native',
    token: discovery.info.token,
    discovery: discovery.info,
  };
  if (dynamic.port === legacy.port && dynamic.url === legacy.url) {
    return [dynamic];
  }
  return [dynamic, legacy];
}

/** 依次探测端点，返回第一个有 HTTP 响应的端点 */
export async function selectReachableRelayEndpoint(input: {
  targets: readonly RelayEndpointTarget[];
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<{ target: RelayEndpointTarget; response: RelayEndpointResponse } | null> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const timeoutMs = input.timeoutMs ?? 1_500;
  for (const target of input.targets) {
    try {
      const response = await fetchImpl(`${target.url}/json/version`, {
        signal: AbortSignal.timeout(timeoutMs),
      });
      let body: unknown = null;
      try {
        body = await response.json();
      } catch {
        // 非 JSON 响应按无版本处理
      }
      return { target, response: { status: response.status, body } };
    } catch {
      continue;
    }
  }
  return null;
}

/** 动态端口优先启动，失败后回退旧固定端口 */
export async function startRelayWithFallback(input: {
  start: (port: number) => Promise<RelayStartedServer>;
  legacyPort: number;
  dynamicPort?: number;
}): Promise<RelayStartResult> {
  const dynamicPort = input.dynamicPort ?? 0;
  // info 动态端口与旧端口相同时只启动旧端口，避免重复监听
  const useDynamic = dynamicPort !== input.legacyPort;
  const candidates = useDynamic ? [dynamicPort, input.legacyPort] : [input.legacyPort];
  const failures: string[] = [];
  for (let index = 0; index < candidates.length; index += 1) {
    const port = candidates[index];
    try {
      const server = await input.start(port);
      if (!Number.isInteger(server.port) || server.port < 1 || server.port > 65535) {
        throw new Error(`relay 返回了非法端口: ${server.port}`);
      }
      return {
        server,
        port: server.port,
        transport: useDynamic && index === 0 ? 'native' : 'legacy-websocket',
      };
    } catch (error) {
      failures.push(`${port}: ${readErrorText(error)}`);
    }
  }
  throw new Error(`relay 启动失败: ${failures.join('; ')}`);
}
