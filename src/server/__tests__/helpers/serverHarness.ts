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
  AddMetalinkInput,
  AddTaskInput,
  AddTorrentBufferInput,
  AddTorrentInput,
  BatchTaskResult,
  DeleteFilesInput,
  DownloadCore,
  MoveTasksInput,
  ReAddTasksInput,
  ServerConfig,
  TaskDto,
  TaskQuery,
} from '../../core/types';
import type { AuthRuntime } from '../../routes/deps';
import type { HeadlessAuthRuntime } from '../../auth/runtime';
import type { StorageService } from '../../core/btStorage/types';
import type {
  HistoryActivitySnapshot,
  HistoryQuery,
  HistoryQueryService,
  HistoryStoreStatus,
  NotificationQuery,
  NotificationRecord,
} from '../../history/types';

/** 请求选项 */
export interface RequestOptions {
  /** 请求方法 */
  method?: string;
  /** JSON 请求体 */
  body?: unknown;
  /** 原始请求体 */
  rawBody?: string | Buffer;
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

/** 测试检查器任务 */
export const inspectorTask: TaskDto = {
  ...task,
  isBt: true,
  trackers: [{ uri: 'udp://tracker.example:6969/announce', tier: 0 }],
  peers: [
    {
      peerId: 'peer-1',
      ip: '127.0.0.2',
      port: 6881,
      amChoking: false,
      peerChoking: false,
      downloadSpeed: 1,
      uploadSpeed: 2,
      seeder: true,
    },
  ],
  servers: [
    {
      index: 1,
      uri: 'https://example.com/file.zip',
      currentUri: 'https://example.com/file.zip',
      downloadSpeed: 3,
    },
  ],
  options: { 'max-tries': '3' },
  uris: [{ uri: 'https://example.com/file.zip', status: 'used' }],
  pieces: {
    pieceLength: 16384,
    numPieces: 4,
    bitfield: 'f0',
    bitfieldTruncated: false,
    completedPieces: 4,
  },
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
): Promise<{
  status: number;
  body: Record<string, unknown> | null;
  headers: Record<string, string | string[] | undefined>;
}> => {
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
          resolve({
            status: res.statusCode ?? 0,
            body,
            headers: res.headers,
          });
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
  const addTorrentTasks = jest.fn(async (_input: AddTorrentInput) => ({
    gids: ['0123456789abcdef'],
    reused: false,
    infoHash: 'a'.repeat(40),
  }));
  const addTorrentBuffer = jest.fn(async (_input: AddTorrentBufferInput) => ({
    gids: ['0123456789abcdef'],
    reused: false,
    infoHash: 'a'.repeat(40),
  }));
  const addMetalinkTasks = jest.fn(async (_input: AddMetalinkInput) => [
    '0123456789abcdef',
  ]);
  const batchResult = (gids: string[]): BatchTaskResult => ({
    results: gids.map((gid) => ({ gid, success: true, error: '' })),
    totalCount: gids.length,
    successCount: gids.length,
    failedCount: 0,
  });
  const batchPause = jest.fn(async (gids: string[]) => batchResult(gids));
  const batchResume = jest.fn(async (gids: string[]) => batchResult(gids));
  const batchRemove = jest.fn(async (gids: string[]) => batchResult(gids));
  const moveTasks = jest.fn(async (input: MoveTasksInput) => ({
    moved: input.gids,
    unchanged: [],
    failed: [],
  }));
  const reAddTasks = jest.fn(async (input: ReAddTasksInput) => ({
    results: input.gids.map((gid) => ({
      gid,
      success: true,
      newGid: 'fedcba9876543210',
      source: 'uri' as const,
    })),
    totalCount: input.gids.length,
    successCount: input.gids.length,
    failedCount: 0,
  }));
  const stopSeeding = jest.fn(async (gids: string[]) => ({
    results: gids.map((gid) => ({
      gid,
      success: true,
      stopped: true,
      error: '',
    })),
    totalCount: gids.length,
    successCount: gids.length,
    failedCount: 0,
  }));
  const updateSeedTarget = jest.fn(
    async (input: { gid: string; patch: Record<string, number> }) => ({
      gid: input.gid,
      success: true,
      paused: false,
      applied: input.patch,
      error: '',
    }),
  );
  const updateSeedTargets = jest.fn(
    async (input: { gids: string[]; patch: Record<string, number> }) => ({
      results: input.gids.map((gid) => ({
        gid,
        success: true,
        paused: false,
        applied: input.patch,
        error: '',
      })),
      totalCount: input.gids.length,
      successCount: input.gids.length,
      failedCount: 0,
    }),
  );
  const deleteFiles = jest.fn(async (input: DeleteFilesInput) => ({
    results: input.gids.map((gid) => ({
      gid,
      success: true,
      deletedFiles: 1,
      error: '',
    })),
    totalCount: input.gids.length,
    successCount: input.gids.length,
    failedCount: 0,
    deletedFileCount: input.gids.length,
  }));
  const getTask = jest.fn(async (_gid: string) => task);
  const getTaskInspector = jest.fn(async (_gid: string) => inspectorTask);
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
    addTorrentTasks,
    addTorrentBuffer,
    addMetalinkTasks,
    batchPause,
    batchResume,
    batchRemove,
    moveTasks,
    reAddTasks,
    stopSeeding,
    updateSeedTarget,
    updateSeedTargets,
    deleteFiles,
    getTask,
    getTaskInspector,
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
    addTorrentTasks,
    addTorrentBuffer,
    addMetalinkTasks,
    batchPause,
    batchResume,
    batchRemove,
    moveTasks,
    reAddTasks,
    stopSeeding,
    updateSeedTarget,
    updateSeedTargets,
    deleteFiles,
    getTask,
    getTaskInspector,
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
 * 创建假历史查询服务
 * @returns 历史服务与各方法
 */
export const createFakeHistory = () => {
  const emptyActivity = (): HistoryActivitySnapshot => ({
    generation: 'test-generation',
    revision: 0,
    coverage: { trackingStartedAt: Date.now(), coverageGapAt: null },
    days: [],
    accuracy: 'exact',
  });
  const status: HistoryStoreStatus = {
    sqliteAvailable: true,
    degraded: false,
    driver: 'fake',
    dbFile: '',
    error: '',
    migrationApplied: true,
  };
  const listHistory = jest.fn(async (query: HistoryQuery) => ({
    tasks: [task],
    total: 1,
    offset: query.offset,
    limit: query.limit,
    status: query.status,
    from: query.from,
    to: query.to,
    degraded: false,
  }));
  const listActivity = jest.fn(async (_days: number) => emptyActivity());
  const queryTransfer = jest.fn(async (_from: number, _to: number) => ({
    downloadBytes: 0,
    uploadBytes: 0,
    rangeDownloadBytes: 0,
    rangeUploadBytes: 0,
    trackingStartedAt: Date.now(),
    coverageGapAt: null,
    revision: 0,
    updatedAt: null,
  }));
  const listNotifications = jest.fn(async (query: NotificationQuery) => ({
    notifications: [] as NotificationRecord[],
    total: 0,
    unread: 0,
    offset: query.offset,
    limit: query.limit,
    degraded: false,
  }));
  const countUnread = jest.fn(async (_includeSilent = false) => 0);
  const markNotificationRead = jest.fn(async (_id: number) => true);
  const markAllNotificationsRead = jest.fn(
    async (_includeSilent = false) => 0,
  );
  const removeNotification = jest.fn(async (_id: number) => true);
  const clearNotifications = jest.fn(async (_includeSilent = false) => 0);
  const getStatus = jest.fn(async () => status);
  const history: HistoryQueryService = {
    listHistory,
    listActivity,
    queryTransfer,
    listNotifications,
    countUnread,
    markNotificationRead,
    markAllNotificationsRead,
    removeNotification,
    clearNotifications,
    getStatus,
  };
  return {
    history,
    listHistory,
    listActivity,
    queryTransfer,
    listNotifications,
    countUnread,
    markNotificationRead,
    markAllNotificationsRead,
    removeNotification,
    clearNotifications,
    getStatus,
  };
};

/**
 * 启动测试服务
 * @param overrides 配置覆盖
 * @param auth 认证运行时
 * @param history 历史查询服务
 * @returns 服务、端口与核心方法
 */
export const startHarness = async (
  overrides: Partial<ServerConfig> = {},
  auth?: AuthRuntime,
  history?: HistoryQueryService,
  headlessAuth?: HeadlessAuthRuntime,
  storage?: StorageService,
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
    deleteMode: 'permanent',
    trashDir: '',
    aria2RpcUrl: 'http://127.0.0.1:6800/jsonrpc',
    aria2Secret: 'rpc-secret',
    aria2TimeoutMs: 1000,
    allowedSchemes: ['http', 'https', 'magnet'],
    maxTasksPerAdd: 10,
    maxTaskQuery: 50,
    maxTorrentUploadBytes: 32 * 1024 * 1024,
    dataDir: path.join(os.tmpdir(), 'yuna-data'),
    settingsFile: path.join(os.tmpdir(), 'yuna-data', 'server-settings.json'),
    historyFile: path.join(os.tmpdir(), 'yuna-data', 'server-history.json'),
    terminalJournalFile: path.join(
      os.tmpdir(),
      'yuna-data',
      'terminal-finalize-journal.jsonl',
    ),
    maxHistory: 1000,
    historyPollMs: 10000,
    geoipDbFile: path.join(os.tmpdir(), 'yuna-data', 'geoip-database.txt'),
    natDiagnosticsFile: path.join(
      os.tmpdir(),
      'yuna-data',
      'nat-diagnostics.json',
    ),
    speedLimitTickMs: 30000,
    remoteExtensionEnabled: false,
    remoteExtensionPublicUrl: '',
    bridgeDataDir: path.join(os.tmpdir(), 'yuna-data', 'bridge'),
    webDir: path.join(os.tmpdir(), 'yuna-no-web'),
    ...overrides,
  };
  const historyFake = history ? null : createFakeHistory();
  const historyService = history ?? historyFake?.history;
  const app = createApp({
    config,
    core: fake.core,
    auth,
    startedAt: Date.now(),
    history: historyService,
    headlessAuth,
    ...(storage ? { storage } : {}),
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const port = (server.address() as AddressInfo).port;
  return {
    ...fake,
    ...(historyFake ?? {}),
    server,
    port,
    config,
    history: historyService as HistoryQueryService,
  };
};

/** 带令牌请求头 */
export const authHeaders = { authorization: 'Bearer secret-token' };
