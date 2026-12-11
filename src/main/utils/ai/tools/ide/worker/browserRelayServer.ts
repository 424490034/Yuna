// info Yuna Browser Relay 服务适配：默认端点探活与 relay 服务启动
// info 服务动态加载，避免 worker 启动期引入大依赖

import * as os from 'node:os';
import * as path from 'node:path';

import {
  classifyRelayProbeResponse,
  UNREACHABLE_RELAY_PROBE,
  type RelayProbeSnapshot,
} from './browserRelayState';
import type { BrowserRelayServerHandle } from './browserRelayHostTypes';
// info v2 发现端点：原生消息主机通过发现文件定位 relay，扩展不再配置固定端口
import {
  createRelayToken,
  detectRelayNativeHostInstalled,
  publishRelayEndpoint,
  resolveRelaySharedDir,
} from '../../../../aiRuntime/ide/browser/v2/runtime';
// info 端点策略：动态端口优先，失败或不可达时回退旧固定端口
import {
  resolveRelayEndpointTargets,
  selectReachableRelayEndpoint,
  startRelayWithFallback,
  type RelayStartedServer,
} from '../../../../aiRuntime/ide/browser/v2/endpoint';
import { resolveRelayDiscoveryPath } from '../../../../aiRuntime/ide/browser/v2/nativeHost';

/** Yuna relay 旧固定端口（动态端口不可用时的回退端口） */
const RELAY_PORT = 9224;

/** Yuna relay 旧固定端点 */
const RELAY_URL = `http://127.0.0.1:${RELAY_PORT}`;

/** 扩展安装子目录（与共享常量 BROWSER_RELAY_EXTENSION_DIR_NAME 保持一致） */
const ENGINE_RELAY_STAGING_SUBDIR = path.join('browser-relay', 'engine-staging');

/** 引擎隔离安装注册表文件名（引擎自更新只写该文件，不触碰 Yuna 扩展注册表） */
const ENGINE_RELAY_REGISTRY_FILE = 'installs.json';

/** 解析引擎 relay 自更新资产目录：与 Yuna 扩展安装目录隔离，避免引擎覆盖 Yuna 扩展 */
export function resolveEngineRelayStagingDir(
  userDataDir: string | undefined = process.env.YUNA_USER_DATA_DIR,
): string {
  return path.join(userDataDir ?? os.tmpdir(), ENGINE_RELAY_STAGING_SUBDIR);
}

/** 解析引擎隔离安装注册表文件：与 Yuna 扩展安装目录分离，避免自更新误写 Yuna 扩展 */
export function resolveEngineRelayRegistryFile(
  userDataDir: string | undefined = process.env.YUNA_USER_DATA_DIR,
): string {
  return path.join(resolveEngineRelayStagingDir(userDataDir), ENGINE_RELAY_REGISTRY_FILE);
}

/** 探活 relay 端点：优先动态发现端点，不可达时回退旧固定端口；快照携带命中端点地址 */
export async function probeYunaBrowserRelay(): Promise<RelayProbeSnapshot> {
  const targets = await resolveRelayEndpointTargets({
    discoveryPath: resolveRelayDiscoveryPath(resolveRelaySharedDir()),
    legacyUrl: RELAY_URL,
  });
  const selected = await selectReachableRelayEndpoint({ targets });
  if (!selected) {
    return UNREACHABLE_RELAY_PROBE;
  }
  const snapshot = classifyRelayProbeResponse(selected.response.status, selected.response.body);
  return { ...snapshot, endpointUrl: selected.target.url.replace(/\/+$/, '') };
}

/** 在指定端口启动上游 relay 服务 */
async function startUpstreamRelay(port: number): Promise<RelayStartedServer> {
  const { startRelayServer } = await import(
    '@oh-my-pi/pi-coding-agent/tools/browser/relay/server'
  );
  const server = startRelayServer({
    port,
    group: { title: 'Yuna', color: 'cyan' },
    // info 引擎自更新只写隔离注册表：绝不指向 Yuna 扩展安装目录
    // info Yuna 扩展写盘与重载由主进程自行负责（browserRelayUpgradeAssembly）
    // info 严禁传 chatOnly：主 relay 传 chatOnly 会关闭 /ext 路由，浏览器扩展将无法接入
    installRegistryFile: resolveEngineRelayRegistryFile(),
  });
  return { port: server.port, stop: () => server.stop() };
}

/** 启动 relay 服务：动态端口优先，失败回退旧固定端口，并发布发现文件 */
export async function startYunaBrowserRelayServer(): Promise<BrowserRelayServerHandle> {
  const sharedDir = resolveRelaySharedDir();
  // info 未注册原生消息主机时旧扩展无法发现动态端口，直接沿用旧固定端口
  const nativeHostInstalled = await detectRelayNativeHostInstalled({
    userDataDir: sharedDir,
  }).catch(() => false);
  const started = await startRelayWithFallback({
    start: startUpstreamRelay,
    legacyPort: RELAY_PORT,
    dynamicPort: nativeHostInstalled ? 0 : RELAY_PORT,
  });
  // info 发布发现端点失败不阻断旧 relay 回退，只影响 v2 原生消息链路
  let releaseLease: (() => Promise<void>) | undefined;
  try {
    const lease = await publishRelayEndpoint({
      sharedDir,
      port: started.port,
      token: createRelayToken(),
    });
    releaseLease = lease.release;
  } catch (error) {
    console.warn(
      `[browserRelay] 发布 relay 发现端点失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  // info 统一引擎侧发现目录：同步发布 omp 引擎发现端点（discoverRelayEndpoints 读取），
  // info 引擎会话无需 browser.relayUrl 设置也能找到本 relay；stop 时撤销
  let releaseEngineDiscovery: (() => Promise<void>) | undefined;
  try {
    const { publishRelayEndpoint: publishEngineDiscovery } = await import(
      '@oh-my-pi/pi-coding-agent/tools/browser/relay/discovery'
    );
    releaseEngineDiscovery = await publishEngineDiscovery(started.port);
  } catch (error) {
    console.warn(
      `[browserRelay] 发布引擎发现端点失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  let stopped = false;
  return {
    stop: () => {
      if (stopped) {
        return;
      }
      stopped = true;
      if (releaseEngineDiscovery) {
        void releaseEngineDiscovery().catch(() => {});
      }
      if (releaseLease) {
        void releaseLease();
      }
      started.server.stop();
    },
  };
}
