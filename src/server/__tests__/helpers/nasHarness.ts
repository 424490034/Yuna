import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp } from '../../app';
import { loadServerConfig, type HeadlessServerConfig } from '../../config';
import {
  createHeadlessAuthRuntime,
  type HeadlessAuthRuntime,
} from '../../auth/runtime';
import type { NasFileAccess, NasGateway, NasIdentity } from '../../platform';
import { NasFiles } from '../../platform';
import type { StorageService } from '../../core/btStorage/types';
import { createFakeCore, createFakeHistory } from './serverHarness';
import type { ServerConfig } from '../../core/types';

/** NAS 测试身份 */
export const NAS_USERS: Record<string, Omit<NasIdentity, 'platform'>> = {
  alice: {
    userId: '1001',
    username: 'alice',
    administrator: false,
  },
  bob: {
    userId: '1002',
    username: 'bob',
    administrator: false,
  },
  admin: {
    userId: '1',
    username: 'admin',
    administrator: true,
  },
};

/** NAS 测试环境选项 */
export interface NasHarnessOptions {
  /** 平台 */
  platform?: 'synology' | 'fnos';
  /** 是否受信监听 */
  trusted?: boolean;
  /** 禁止写权限的用户 */
  denyWrites?: string[];
  /** BT 存储服务 */
  storage?: StorageService;
}

/** NAS 测试环境 */
export interface NasHarness {
  /** HTTP 服务 */
  server: http.Server;
  /** 监听端口 */
  port: number;
  /** 配置 */
  config: HeadlessServerConfig;
  /** 认证运行时 */
  auth: HeadlessAuthRuntime;
  /** 文件访问 */
  files: NasFiles;
  /** 下载根目录 */
  root: string;
  /** 假核心 */
  core: ReturnType<typeof createFakeCore>;
  /** 关闭并清理 */
  close: () => Promise<void>;
}

/**
 * 创建测试文件访问
 * @param root 根目录
 * @param denyWrites 禁止写权限的用户
 * @returns 文件访问
 */
const createTestAccess = (
  root: string,
  denyWrites: string[],
): NasFileAccess => ({
  platform: 'fnos',
  async authorizedRoots() {
    return [root];
  },
  async checkAccess(user, _candidate, permission) {
    if (permission === 'readable' || permission === 'deletable') {
      return true;
    }
    return !denyWrites.includes(user.username);
  },
});

/**
 * 创建测试身份网关
 * @param platform 平台
 * @returns 网关
 */
const createTestGateway = (
  platform: 'synology' | 'fnos',
): NasGateway => ({
  platform,
  async authenticate(context) {
    const raw = context.headers['x-test-nas-user'];
    const name = Array.isArray(raw) ? raw[0] : raw;
    if (typeof name !== 'string' || !(name in NAS_USERS)) {
      return null;
    }
    return { platform, ...NAS_USERS[name] };
  },
});

/**
 * 启动 NAS 测试环境
 * @param options 选项
 * @returns 测试环境
 */
export const startNasHarness = async (
  options: NasHarnessOptions = {},
): Promise<NasHarness> => {
  const platform = options.platform ?? 'fnos';
  const base = mkdtempSync(path.join(os.tmpdir(), 'yuna-nas-'));
  const root = path.join(base, 'downloads');
  const dataDir = path.join(base, 'data');
  const packageDir = path.join(base, 'package');
  const socketPath = path.join(packageDir, 'app.sock');
  mkdirSync(root, { recursive: true });
  mkdirSync(packageDir, { recursive: true });
  const env: NodeJS.ProcessEnv = {
    YUNA_AUTH_MODE: platform,
    YUNA_NAS_SOCKET: socketPath,
    YUNA_NAS_ROOTS: root,
    YUNA_DATA_DIR: dataDir,
    YUNA_DOWNLOAD_DIR: root,
    ...(platform === 'fnos'
      ? { TRIM_APPDEST: packageDir }
      : { SYNOPKG_PKGVAR: packageDir }),
  };
  const config = loadServerConfig({ env, cwd: base });
  const auth = createHeadlessAuthRuntime(config.auth);
  const files = new NasFiles(
    createTestAccess(root, options.denyWrites ?? []),
  );
  const gateway = createTestGateway(platform);
  const core = createFakeCore();
  const history = createFakeHistory();
  const app = createApp({
    config: config as ServerConfig,
    core: core.core,
    history: history.history,
    headlessAuth: auth,
    nas: {
      platform,
      gateway,
      files,
      isTrustedListener: () => options.trusted ?? true,
    },
    ...(options.storage ? { storage: options.storage } : {}),
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const port = (server.address() as AddressInfo).port;
  return {
    server,
    port,
    config,
    auth,
    files,
    root,
    core,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      rmSync(base, { recursive: true, force: true });
    },
  };
};
