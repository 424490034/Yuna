// info Yuna Browser Relay 宿主入口：默认实例单飞、状态查询与退出清理
// info 启动/接管状态机位于 browserRelayHostCore，默认端点与服务适配位于 browserRelayServer

import { createYunaBrowserRelayHost } from './browserRelayHostCore';
import type {
  BrowserRelayHost,
  BrowserRelayHostDeps,
} from './browserRelayHostTypes';
import { probeYunaBrowserRelay, startYunaBrowserRelayServer } from './browserRelayServer';
import type { BrowserRelayEnsureResult } from './browserRelayState';

export type {
  BrowserRelayEnsureResult,
  BrowserRelayLifecycleStatus,
  BrowserRelaySource,
} from './browserRelayState';
export type {
  BrowserRelayHost,
  BrowserRelayHostDeps,
  BrowserRelayHostOptions,
  BrowserRelayServerHandle,
} from './browserRelayHostTypes';
export { createYunaBrowserRelayHost } from './browserRelayHostCore';
export { probeYunaBrowserRelay } from './browserRelayServer';

/** 默认宿主依赖 */
const defaultDeps: BrowserRelayHostDeps = {
  probe: probeYunaBrowserRelay,
  start: startYunaBrowserRelayServer,
};

/** 进程内默认宿主 */
let defaultHost: BrowserRelayHost | null = null;

/** 获取默认宿主 */
function getDefaultHost(): BrowserRelayHost {
  defaultHost ??= createYunaBrowserRelayHost(defaultDeps);
  return defaultHost;
}

/** 单次探测扩展是否已连接（不等待、不启动服务） */
export async function isYunaBrowserRelayConnected(): Promise<boolean> {
  const snapshot = await probeYunaBrowserRelay();
  return snapshot.connected;
}

/** 确保 Yuna Browser Relay 可用（结果携带可查询的生命周期状态） */
export function ensureYunaBrowserRelay(): Promise<BrowserRelayEnsureResult> {
  return getDefaultHost().ensure();
}

/** 读取最近一次 ensure 结果 */
export function getYunaBrowserRelayLastResult(): BrowserRelayEnsureResult | null {
  return defaultHost?.getLastResult() ?? null;
}

/** 退出清理：停止服务并清空单飞与定时器 */
export function disposeYunaBrowserRelay(): void {
  const host = defaultHost;
  defaultHost = null;
  host?.dispose();
}
