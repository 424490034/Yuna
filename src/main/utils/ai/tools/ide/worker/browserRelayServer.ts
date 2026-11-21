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
  publishRelayEndpoint,
  resolveRelaySharedDir,
} from '../../../../aiRuntime/ide/browser/v2/runtime';

/** Yuna relay 默认端口（与扩展 options 默认值保持一致） */
const RELAY_PORT = 9224;

/** Yuna relay 端点 */
const RELAY_URL = `http://127.0.0.1:${RELAY_PORT}`;

/** 扩展安装子目录（与共享常量 BROWSER_RELAY_EXTENSION_DIR_NAME 保持一致） */
const ENGINE_RELAY_STAGING_SUBDIR = path.join('browser-relay', 'engine-staging');

/** 解析引擎 relay 自更新资产目录：与 Yuna 扩展安装目录隔离，避免引擎覆盖 Yuna 扩展 */
export function resolveEngineRelayStagingDir(
  userDataDir: string | undefined = process.env.YUNA_USER_DATA_DIR,
): string {
  return path.join(userDataDir ?? os.tmpdir(), ENGINE_RELAY_STAGING_SUBDIR);
}

/** relay 探活超时（毫秒） */
const PROBE_TIMEOUT_MS = 1500;

/** 探活 relay 端点 */
export async function probeYunaBrowserRelay(): Promise<RelayProbeSnapshot> {
  try {
    const response = await fetch(`${RELAY_URL}/json/version`, {
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      // 非 JSON 响应按无版本处理
    }
    return classifyRelayProbeResponse(response.status, body);
  } catch {
    return UNREACHABLE_RELAY_PROBE;
  }
}

/** 启动 relay 服务 */
export async function startYunaBrowserRelayServer(): Promise<BrowserRelayServerHandle> {
  const { startRelayServer } = await import(
    '@oh-my-pi/pi-coding-agent/tools/browser/relay/server'
  );
  const server = startRelayServer({
    port: RELAY_PORT,
    group: { title: 'Yuna', color: 'cyan' },
    // info 引擎自更新只写 omp 原生扩展资产：用隔离目录，绝不指向 Yuna 扩展安装目录
    // info Yuna 扩展写盘与重载由主进程自行负责（browserRelayUpgradeAssembly）
    extensionDir: resolveEngineRelayStagingDir(),
  });
  // info 发布发现端点失败不阻断旧 relay 回退，只影响 v2 原生消息链路
  let releaseLease: (() => Promise<void>) | undefined;
  try {
    const lease = await publishRelayEndpoint({
      sharedDir: resolveRelaySharedDir(),
      port: server.port,
      token: createRelayToken(),
    });
    releaseLease = lease.release;
  } catch (error) {
    console.warn(
      `[browserRelay] 发布 relay 发现端点失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return {
    stop: () => {
      if (releaseLease) {
        void releaseLease();
      }
      server.stop();
    },
  };
}
