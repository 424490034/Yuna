import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp } from '../../app';
import { loadServerConfig, type HeadlessServerConfig } from '../../config';
import {
  createHeadlessAuthRuntime,
  type HeadlessAuthRuntime,
  type IssuedSession,
} from '../../auth/runtime';
import { createHeadlessPluginManager } from '../../core/plugins/manager';
import { createMemoryPluginStore } from '../../core/plugins/store';
import {
  NAT_CAPABILITIES,
  NatService,
  type NatSettings,
  type NatStatusView,
} from '../../core/nat';
import { GeoIpService, type GeoIpSettings } from '../../core/geoip';
import {
  SpeedLimitService,
  applySpeedLimitPatch,
  normalizeSpeedLimitSettings,
  type SpeedLimitSettings,
} from '../../core/speedLimit';
import type { MediaService, MediaTask } from '../../core/media';
import {
  createManifest,
  createTestKeyPair,
  signPluginDirectory,
  toTrustedKey,
  writePluginDirectory,
  type TestKeyPair,
} from './pluginFixtures';
import { createFakeCore, createFakeHistory } from './serverHarness';

/** NAT 测试配置 */
const NAT_SETTINGS: NatSettings = {
  enabled: true,
  preferredProtocol: 'auto',
  mappingTtl: 1200,
  gateway: '',
  remapOnNetworkChange: true,
  stunServers: ['stun.example.com:3478'],
  natTypeDetectionEnabled: true,
  portReachabilityCheckEnabled: false,
  portCheckerEndpoints: [],
  autoDiagnostic: false,
  diagnosticIntervalSec: 3600,
};

/** GeoIP 测试配置 */
const GEOIP_SETTINGS: GeoIpSettings = {
  enabled: false,
  source: 'custom',
  customUrl: '',
  autoUpdate: false,
  autoUpdateIntervalDays: 7,
  lastUpdatedAt: 0,
  databaseVersion: '',
  allowRemoteLookup: false,
};

/** 媒体任务夹具 */
const MEDIA_TASK: MediaTask = {
  id: 'media-1',
  ownerId: 'user:test',
  url: 'https://cdn.example.com/movie.m3u8',
  kind: 'hls',
  dir: '/downloads',
  filename: 'movie.mp4',
  outputPath: '/downloads/movie.mp4',
  status: 'downloading',
  progress: 40,
  downloadedBytes: 100,
  totalBytes: 0,
  durationMs: 4000,
  segmentsTotal: 2,
  segmentsCompleted: 1,
  error: '',
  sourcePage: '',
  createdAt: 1,
  updatedAt: 2,
  completedAt: 0,
};

/** 角色门禁测试环境 */
export interface RoleGuardHarness {
  /** HTTP 服务 */
  server: http.Server;
  /** 监听端口 */
  port: number;
  /** 服务配置 */
  config: HeadlessServerConfig;
  /** 认证运行时 */
  runtime: HeadlessAuthRuntime;
  /** 管理员会话 */
  adminSession: IssuedSession;
  /** 下载者会话 */
  downloaderSession: IssuedSession;
  /** 只读会话 */
  viewerSession: IssuedSession;
  /** 插件测试密钥 */
  keyPair: TestKeyPair;
  /** 创建并签名一个插件目录 */
  createSignedPlugin: (id: string) => Promise<string>;
  /** 关闭服务并清理临时目录 */
  close: () => Promise<void>;
}

/**
 * 创建媒体服务替身
 * @returns 媒体服务与调用记录
 */
const createFakeMediaService = (): MediaService => ({
  create: jest.fn(async () => MEDIA_TASK),
  list: jest.fn(() => [MEDIA_TASK]),
  get: jest.fn(() => MEDIA_TASK),
  pause: jest.fn(async () => MEDIA_TASK),
  resume: jest.fn(async () => MEDIA_TASK),
  cancel: jest.fn(async () => MEDIA_TASK),
  retry: jest.fn(async () => MEDIA_TASK),
  clearFinished: jest.fn(() => 0),
  listMergeSegments: jest.fn(async () => []),
  mergeSegments: jest.fn(async () => ({
    taskId: MEDIA_TASK.id,
    outputPath: '/downloads/movie-merged.ts',
    filename: 'movie-merged.ts',
    segmentCount: 1,
    inputBytes: 1,
    outputBytes: 1,
  })),
  ffmpegStatus: jest.fn(() => ({
    available: true,
    path: '/usr/bin/ffmpeg',
    source: 'system-path' as const,
  })),
  waitForCompletion: jest.fn(async () => MEDIA_TASK),
  dispose: jest.fn(),
});

/**
 * 启动角色门禁测试环境
 * @returns 测试环境
 */
export const startRoleGuardHarness = async (): Promise<RoleGuardHarness> => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'yuna-role-guard-'));
  const config = loadServerConfig({
    env: {
      YUNA_DATA_DIR: directory,
      YUNA_AUTH_TOKEN: 'secret-token',
      YUNA_AUTH_ADMIN_GROUPS: 'admins',
      YUNA_AUTH_DOWNLOADER_GROUPS: 'developers',
    },
    cwd: directory,
  });
  const runtime = createHeadlessAuthRuntime(config.auth);

  /** 按分组签发会话 */
  const issue = (
    subject: string,
    groups: string[],
  ): IssuedSession =>
    runtime.issueSession({
      provider: 'ldap',
      subject,
      username: subject,
      displayName: subject,
      email: '',
      groups,
    });
  const adminSession = issue('admin-user', ['admins']);
  const downloaderSession = issue('downloader-user', ['developers']);
  const viewerSession = issue('viewer-user', []);

  const natStatus: NatStatusView = {
    settings: NAT_SETTINGS,
    engine: { btPort: 21301, dhtPort: 26701, engineRunning: true },
    mapping: {
      clientActive: true,
      mappings: { 21301: true },
      lastError: '',
      lastAttemptAt: 0,
    },
    phase: 'idle',
    capabilities: { ...NAT_CAPABILITIES },
  };
  const nat = new NatService({
    getSettings: () => NAT_SETTINGS,
    getEngine: () => natStatus.engine,
    getMappingStatus: () => natStatus.mapping,
    remap: jest.fn(async () => undefined),
    probeStun: jest.fn(async () => ({
      samples: [
        { ip: '8.8.8.8', port: 5000, server: 'a', elapsedMs: 1 },
        { ip: '8.8.8.8', port: 5000, server: 'b', elapsedMs: 2 },
      ],
      failures: [],
      elapsedMs: 3,
    })),
  });
  const geoip = new GeoIpService({
    dbPath: path.join(directory, 'geoip.json'),
    getSettings: () => GEOIP_SETTINGS,
  });
  let speedState: SpeedLimitSettings = normalizeSpeedLimitSettings({
    base: { download: 100, upload: 10 },
    alt: { download: 50, upload: 5 },
  });
  const speedLimit = new SpeedLimitService({
    getSettings: () => speedState,
    saveSettings: (patch) => {
      speedState = applySpeedLimitPatch(speedState, patch);
      return speedState;
    },
    rpc: { changeGlobalOption: jest.fn(async () => 'OK') },
    isEngineReady: () => true,
  });

  const keyPair = createTestKeyPair();
  const plugins = createHeadlessPluginManager({
    baseDir: path.join(directory, 'plugins'),
    store: createMemoryPluginStore(),
    trustedKeys: [toTrustedKey(keyPair)],
    now: () => 1_700_000_000_000,
    timeoutMs: 500,
  });

  const fake = createFakeCore();
  const historyFake = createFakeHistory();
  const app = createApp({
    config,
    core: fake.core,
    history: historyFake.history,
    headlessAuth: runtime,
    nat,
    geoip,
    speedLimit,
    media: createFakeMediaService(),
    plugins,
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const port = (server.address() as AddressInfo).port;

  /** 创建并签名插件目录 */
  const createSignedPlugin = async (id: string): Promise<string> => {
    const manifest = createManifest({
      id,
      name: id,
      hooks: ['beforeCreate'],
      permissions: ['log'],
      commands: [{ id: 'echo', title: 'echo', public: true }],
    });
    const pluginDir = path.join(directory, 'sources', id);
    await writePluginDirectory(
      pluginDir,
      manifest,
      "yuna.commands.register('echo', function (payload) { return payload; });",
    );
    await signPluginDirectory(
      pluginDir,
      { id: String(manifest.id), version: String(manifest.version) },
      keyPair,
    );
    return pluginDir;
  };

  /** 关闭服务并清理临时目录 */
  const close = async (): Promise<void> => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(directory, { recursive: true, force: true });
  };

  return {
    server,
    port,
    config,
    runtime,
    adminSession,
    downloaderSession,
    viewerSession,
    keyPair,
    createSignedPlugin,
    close,
  };
};
