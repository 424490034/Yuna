// 桥服务集成测试的 HTTP/WS 运行环境

import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { createApp } from '../../../app';
import { createFakeCore } from '../../../__tests__/helpers/serverHarness';
import type { ServerConfig } from '../../../core/types';
import { createBridgeRuntime, type BridgeRuntime } from '../../runtime';

/** 测试服务句柄 */
export interface BridgeHarness {
  /** HTTP 服务 */
  server: http.Server;
  /** 监听端口 */
  port: number;
  /** 服务配置 */
  config: ServerConfig;
  /** 桥运行时 */
  bridge: BridgeRuntime;
  /** 假下载核心 */
  core: ReturnType<typeof createFakeCore>;
  /** 临时数据目录 */
  directory: string;
  /** 停止服务并清理 */
  stop: () => Promise<void>;
}

/** 创建测试配置 */
const createConfig = (directory: string): ServerConfig => ({
  host: '127.0.0.1',
  port: 0,
  authToken: 'secret-token',
  operatorTokenFile: path.join(directory, 'operator-token'),
  deviceTokensFile: path.join(directory, 'device-tokens.json'),
  tlsCertFile: '',
  tlsKeyFile: '',
  trustProxy: false,
  bindLoopback: true,
  downloadDir: path.join(directory, 'downloads'),
  allowedDirs: [path.join(directory, 'downloads')],
  deleteMode: 'permanent',
  trashDir: '',
  aria2RpcUrl: 'http://127.0.0.1:6800/jsonrpc',
  aria2Secret: '',
  aria2TimeoutMs: 1000,
  allowedSchemes: ['http', 'https', 'magnet'],
  maxTasksPerAdd: 10,
  maxTaskQuery: 50,
  maxTorrentUploadBytes: 32 * 1024 * 1024,
  dataDir: path.join(directory, 'data'),
  settingsFile: path.join(directory, 'data', 'server-settings.json'),
  historyFile: path.join(directory, 'data', 'server-history.json'),
  terminalJournalFile: path.join(
    directory,
    'data',
    'terminal-finalize-journal.jsonl',
  ),
  maxHistory: 100,
  historyPollMs: 60000,
  geoipDbFile: path.join(directory, 'data', 'geoip-database.txt'),
  natDiagnosticsFile: path.join(directory, 'data', 'nat-diagnostics.json'),
  speedLimitTickMs: 30000,
  remoteExtensionEnabled: true,
  remoteExtensionPublicUrl: 'ws://public.example',
  bridgeDataDir: path.join(directory, 'bridge'),
  webDir: path.join(directory, 'no-web'),
});

/**
 * 启动带桥接的测试服务
 * @param overrides 配置覆盖项
 * @returns 测试服务句柄
 */
export const startBridgeHarness = async (
  overrides: Partial<ServerConfig> = {},
): Promise<BridgeHarness> => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'yuna-bridge-'));
  const config = { ...createConfig(directory), ...overrides };
  const core = createFakeCore();
  const bridge = await createBridgeRuntime({ config, core: core.core });
  if (bridge === null) {
    throw new Error('桥运行时未创建');
  }
  const app = createApp({ config, core: core.core, bridge });
  const server = http.createServer(app);
  bridge.attach(server);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const port = (server.address() as AddressInfo).port;
  return {
    server,
    port,
    config,
    bridge,
    core,
    directory,
    stop: async () => {
      bridge.close();
      const closed = new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
      server.closeAllConnections();
      await closed;
      await rm(directory, { recursive: true, force: true });
    },
  };
};
