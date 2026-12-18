// info Browser Relay v2 运行时装配：发布 relay 发现端点、探测原生消息主机与读取发现状态
// info 发现目录与原生主机脚本保持同一套平台规则，避免应用与主机看到不同路径

import { randomUUID } from 'node:crypto';
import { access } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { BrowserTargetIdentity } from '../browserTargetIdentity';
import {
  BROWSER_RELAY_NATIVE_HOST_DIR,
  readRelayDiscovery,
  resolveRelayDiscoveryPath,
  resolveRelayNativeHostManifestPaths,
  writeRelayDiscovery,
  type RelayDiscoveryInfo,
} from './nativeHost';
import { consumePanelResumeLaunch, type PanelResumeLaunchResult } from './resumeLaunch';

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
  targetBinding?: string;
  targetIdentity?: BrowserTargetIdentity;
  now?: () => number;
}): Promise<{ discoveryPath: string; info: RelayDiscoveryInfo; release: () => Promise<void> }> {
  const discoveryPath = resolveRelayDiscoveryPath(input.sharedDir);
  const info = await writeRelayDiscovery({
    targetPath: discoveryPath,
    port: input.port,
    token: input.token,
    pid: input.pid ?? process.pid,
    ...(input.targetBinding ? { targetBinding: input.targetBinding } : {}),
    ...(input.targetIdentity ? { targetIdentity: input.targetIdentity } : {}),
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

/** 解析会话恢复允许根目录：用户数据、共享目录、用户主目录与临时目录 */
export function resolveRelayResumeSessionRoots(options: {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  home?: string;
  userDataDir?: string;
} = {}): string[] {
  const env = options.env ?? process.env;
  const home = options.home ?? os.homedir();
  const roots = new Set<string>();
  if (options.userDataDir) {
    roots.add(options.userDataDir);
  }
  if (env.YUNA_USER_DATA_DIR) {
    roots.add(env.YUNA_USER_DATA_DIR);
  }
  roots.add(resolveRelaySharedDir({ env, platform: options.platform, home }));
  roots.add(home);
  roots.add(os.tmpdir());
  return [...roots];
}

/** 消费原生宿主恢复参数：在启动 relay worker/daemon 前调用既有会话恢复逻辑 */
export async function consumeRelayResumeLaunchArg(input: {
  /** 命令行参数 */
  argv: readonly string[];
  /** 环境变量 */
  env?: NodeJS.ProcessEnv;
  /** 目标平台 */
  platform?: NodeJS.Platform;
  /** 用户主目录 */
  home?: string;
  /** 用户数据目录 */
  userDataDir?: string;
  /** 已知历史会话列表，缺省时信任调用方路径 */
  sessions?: unknown;
  /** 当前时间 */
  now?: number;
  /** 会话有效期 */
  maxAgeMs?: number;
  /** 既有会话恢复动作 */
  restore: (sessionPath: string) => Promise<void> | void;
}): Promise<PanelResumeLaunchResult> {
  return consumePanelResumeLaunch({
    argv: input.argv,
    options: {
      home: input.home ?? os.homedir(),
      roots: resolveRelayResumeSessionRoots(input),
      ...(input.sessions === undefined ? {} : { sessions: input.sessions }),
      ...(input.now === undefined ? {} : { now: input.now }),
      ...(input.maxAgeMs === undefined ? {} : { maxAgeMs: input.maxAgeMs }),
    },
    restore: input.restore,
  });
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
