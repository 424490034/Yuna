import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp } from '../../app';
import {
  createDefaultSettings,
  mergeSettings,
  type ServerSettings,
} from '../../core/settings';
import type {
  AddTaskInput,
  DownloadCore,
  ServerConfig,
  TaskDto,
  TaskQuery,
} from '../../core/types';
import type { AuthRuntime } from '../../routes/deps';

/** 请求选项 */
export interface RequestOptions {
  /** 请求方法 */
  method?: string;
  /** JSON 请求体 */
  body?: unknown;
  /** 原始请求体 */
  rawBody?: string;
  /** 请求头 */
  headers?: Record<string, string>;
}

/** 测试任务 */
export const task: TaskDto = {
  gid: '0123456789abcdef',
  status: 'active',
  name: 'file.zip',
  dir: '/downloads',
  totalLength: 100,
  completedLength: 50,
  downloadSpeed: 10,
  uploadSpeed: 0,
  progress: 50,
  connections: 2,
  isBt: false,
  errorCode: '',
  errorMessage: '',
  files: [],
};

/**
 * 发送 HTTP 请求
 * @param targetPort 端口
 * @param route 路径
 * @param options 请求选项
 * @returns 状态码与 JSON 响应
 */
export const request = (
  targetPort: number,
  route: string,
  options: RequestOptions = {},
): Promise<{ status: number; body: Record<string, unknown> | null }> => {
  return new Promise((resolve, reject) => {
    const payload =
      options.rawBody !== undefined
        ? options.rawBody
        : options.body === undefined
          ? undefined
          : JSON.stringify(options.body);
    const req = http.request(
      {
        host: '127.0.0.1',
        port: targetPort,
        path: route,
        method: options.method ?? 'GET',
        headers: {
          ...(payload !== undefined
            ? {
                'content-type': 'application/json',
                'content-length': Buffer.byteLength(payload),
              }
            : {}),
          ...(options.headers ?? {}),
        },
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          raw += chunk;
        });
        res.on('end', () => {
          let body: Record<string, unknown> | null = null;
          if (raw) {
            try {
              body = JSON.parse(raw) as Record<string, unknown>;
            } catch {
              body = null;
            }
          }
          resolve({ status: res.statusCode ?? 0, body });
        });
      },
    );
    req.on('error', reject);
    if (payload !== undefined) {
      req.write(payload);
    }
    req.end();
  });
};

/**
 * 创建假下载核心
 * @returns 核心实例与各方法
 */
export const createFakeCore = () => {
  const listTasks = jest.fn(async (_query: TaskQuery) => [task]);
  const addTasks = jest.fn(async (_input: AddTaskInput) => [
    '0123456789abcdef',
  ]);
  const getTask = jest.fn(async (_gid: string) => task);
  const setTaskFiles = jest.fn(
    async (_gid: string, _indexes: number[]) => undefined,
  );
  const cancelTask = jest.fn(async (_gid: string) => undefined);
  const pauseTask = jest.fn(async (_gid: string) => undefined);
  const resumeTask = jest.fn(async (_gid: string) => undefined);
  const removeTask = jest.fn(async (_gid: string) => undefined);
  const pauseAll = jest.fn(async () => undefined);
  const resumeAll = jest.fn(async () => undefined);
  const clearStopped = jest.fn(async () => undefined);
  const getStats = jest.fn(async () => ({
    downloadSpeed: 1024,
    uploadSpeed: 32,
    numActive: 2,
    numWaiting: 3,
    numStopped: 4,
    numStoppedTotal: 5,
  }));
  const engineInfo = jest.fn(async () => ({
    reachable: true,
    version: '1.37.0',
    error: '',
  }));
  let settingsState: ServerSettings = createDefaultSettings();
  const getSettings = jest.fn(async () => settingsState);
  const updateSettings = jest.fn(
    async (input: Partial<ServerSettings>) => {
      settingsState = mergeSettings(settingsState, input);
      return settingsState;
    },
  );
  const syncTrackers = jest.fn(async (_url: string) => {
    settingsState = mergeSettings(settingsState, {
      trackers: ['udp://tracker.example:6969/announce'],
    });
    return settingsState;
  });
  const listHistory = jest.fn(async (_query: TaskQuery) => [task]);
  const core: DownloadCore = {
    listTasks,
    addTasks,
    getTask,
    setTaskFiles,
    cancelTask,
    pauseTask,
    resumeTask,
    removeTask,
    pauseAll,
    resumeAll,
    clearStopped,
    getStats,
    engineInfo,
    getSettings,
    updateSettings,
    syncTrackers,
    listHistory,
  };
  return {
    core,
    listTasks,
    addTasks,
    getTask,
    setTaskFiles,
    cancelTask,
    pauseTask,
    resumeTask,
    removeTask,
    pauseAll,
    resumeAll,
    clearStopped,
    getStats,
    engineInfo,
    getSettings,
    updateSettings,
    syncTrackers,
    listHistory,
  };
};

/**
 * 启动测试服务
 * @param overrides 配置覆盖
 * @param auth 认证运行时
 * @returns 服务、端口与核心方法
 */
export const startHarness = async (
  overrides: Partial<ServerConfig> = {},
  auth?: AuthRuntime,
) => {
  const fake = createFakeCore();
  const config: ServerConfig = {
    host: '127.0.0.1',
    port: 0,
    authToken: 'secret-token',
    operatorTokenFile: path.join(os.tmpdir(), 'yuna-data', 'operator-token'),
    deviceTokensFile: path.join(os.tmpdir(), 'yuna-data', 'device-tokens.json'),
    tlsCertFile: '',
    tlsKeyFile: '',
    trustProxy: false,
    bindLoopback: true,
    downloadDir: path.join(os.tmpdir(), 'yuna-downloads'),
    allowedDirs: [path.join(os.tmpdir(), 'yuna-downloads')],
    aria2RpcUrl: 'http://127.0.0.1:6800/jsonrpc',
    aria2Secret: 'rpc-secret',
    aria2TimeoutMs: 1000,
    allowedSchemes: ['http', 'https', 'magnet'],
    maxTasksPerAdd: 10,
    maxTaskQuery: 50,
    dataDir: path.join(os.tmpdir(), 'yuna-data'),
    settingsFile: path.join(os.tmpdir(), 'yuna-data', 'server-settings.json'),
    historyFile: path.join(os.tmpdir(), 'yuna-data', 'server-history.json'),
    maxHistory: 1000,
    historyPollMs: 10000,
    remoteExtensionEnabled: false,
    remoteExtensionPublicUrl: '',
    bridgeDataDir: path.join(os.tmpdir(), 'yuna-data', 'bridge'),
    webDir: path.join(os.tmpdir(), 'yuna-no-web'),
    ...overrides,
  };
  const app = createApp({ config, core: fake.core, auth, startedAt: Date.now() });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const port = (server.address() as AddressInfo).port;
  return { ...fake, server, port, config };
};

/** 带令牌请求头 */
export const authHeaders = { authorization: 'Bearer secret-token' };
