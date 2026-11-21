// info Browser Relay v2 运行时装配：发布 relay 发现端点、探测原生消息主机与读取发现状态
// info 发现目录与原生主机脚本保持同一套平台规则，避免应用与主机看到不同路径

import { randomUUID } from 'node:crypto';
import { access } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  BROWSER_RELAY_NATIVE_HOST_DIR,
  readRelayDiscovery,
  resolveRelayDiscoveryPath,
  resolveRelayNativeHostManifestPaths,
  writeRelayDiscovery,
  type RelayDiscoveryInfo,
} from './nativeHost';

/** 共享数据目录名 */
const SHARED_DIR_NAME = 'Yuna';

/** 解析共享数据目录 */
export function resolveRelaySharedDir(options: {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  home?: string;
} = {}): string {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const home = options.home ?? os.homedir();
  if (env.YUNA_USER_DATA_DIR) {
    return env.YUNA_USER_DATA_DIR;
  }
  if (platform === 'win32') {
    return path.join(env.APPDATA ?? path.join(home, 'AppData', 'Roaming'), SHARED_DIR_NAME);
  }
  if (platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', SHARED_DIR_NAME);
  }
  return path.join(env.XDG_CONFIG_HOME ?? path.join(home, '.config'), SHARED_DIR_NAME);
}

/** 生成随机访问令牌 */
export function createRelayToken(): string {
  return randomUUID().replace(/-/g, '');
}

/** 发布 relay 发现信息 */
export async function publishRelayEndpoint(input: {
  sharedDir: string;
  port: number;
  token: string;
  pid?: number;
  now?: () => number;
}): Promise<{ discoveryPath: string; info: RelayDiscoveryInfo; release: () => Promise<void> }> {
  const discoveryPath = resolveRelayDiscoveryPath(input.sharedDir);
  const info = await writeRelayDiscovery({
    targetPath: discoveryPath,
    port: input.port,
    token: input.token,
    pid: input.pid ?? process.pid,
    now: input.now,
  });
  return {
    discoveryPath,
    info,
    release: async () => {
      const { removeRelayDiscovery } = await import('./nativeHost');
      await removeRelayDiscovery(discoveryPath);
    },
  };
}

/** 读取 relay 发现状态 */
export async function readRelayEndpoint(sharedDir: string): Promise<{
  available: boolean;
  reason?: string;
  discoveryPath: string;
  info?: RelayDiscoveryInfo;
}> {
  const discoveryPath = resolveRelayDiscoveryPath(sharedDir);
  const result = await readRelayDiscovery({ targetPath: discoveryPath });
  return {
    available: result.ok,
    ...(result.reason ? { reason: result.reason } : {}),
    discoveryPath,
    ...(result.info ? { info: result.info } : {}),
  };
}

/** 解析原生主机安装目录 */
export function resolveRelayNativeHostInstallDir(userDataDir: string): string {
  return path.join(userDataDir, BROWSER_RELAY_NATIVE_HOST_DIR);
}

/** 探测原生主机是否已注册 */
export async function detectRelayNativeHostInstalled(input: {
  userDataDir: string;
  platform?: NodeJS.Platform;
  home?: string;
  configHome?: string;
}): Promise<boolean> {
  const platform = input.platform ?? process.platform;
  const home = input.home ?? os.homedir();
  const configHome = input.configHome ?? process.env.XDG_CONFIG_HOME ?? path.join(home, '.config');
  const manifestPaths = resolveRelayNativeHostManifestPaths({
    platform,
    installDir: resolveRelayNativeHostInstallDir(input.userDataDir),
    home,
    configHome,
  });
  for (const manifestPath of Object.values(manifestPaths)) {
    try {
      await access(manifestPath);
      return true;
    } catch {
      continue;
    }
  }
  return false;
}
