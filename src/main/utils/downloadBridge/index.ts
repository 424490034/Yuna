import path from 'node:path';
import { app } from 'electron';
import { Aria2Application } from '../aria2/Aria2Application';
import { BRIDGE_DIRECTORY_NAME, CLIENTS_STORE_FILENAME } from './constants';
import { DownloadBridgeServer } from './bridgeServer';
import {
  createBridgeTaskController,
  type BridgeTaskEngineClient,
} from './bridgeTasks';
import { createAria2Submitter } from './downloadSubmit';
import { createSubmitReceiptStore } from './submitReceiptStore';
import {
  parseTrustedExtensionIds,
  TRUSTED_EXTENSION_IDS_ENV,
} from './extensionTrust';
import { getNativeHostStatus } from './nativeHost/status';
import type { MdxpEngineStatus } from './mdxpTypes';
import { PairingService } from './pairingService';
import { registerExtensionReloadSender } from './extensionReload';
import {
  disposeSharedMediaDownloader,
  getSharedMediaDownloader,
} from './mediaDownload';
import { TrustedClientStore } from './tokenStore';
import type { BridgeHealthInfo } from './types';

/** 桥接运行时 */
interface DownloadBridgeRuntime {
  /** 桥接服务 */
  server: DownloadBridgeServer;
  /** 令牌存储 */
  store: TrustedClientStore;
  /** 配对服务 */
  pairing: PairingService;
}

/** 单例运行时 */
let runtime: DownloadBridgeRuntime | null = null;

/** 启动中的 Promise，避免并发重复启动 */
let starting: Promise<void> | null = null;

/**
 * 读取 aria2 引擎状态
 * @returns 引擎状态
 */
const readEngineStatus = async (): Promise<MdxpEngineStatus> => {
  const client = Aria2Application.engineClient;
  if (!client) {
    return { state: 'stopped', version: null, error: null };
  }
  if (!Aria2Application.engineClientReady) {
    return { state: 'starting', version: null, error: null };
  }
  try {
    const info: unknown = await client.getVersion();
    const version =
      info &&
      typeof info === 'object' &&
      typeof (info as { version?: unknown }).version === 'string'
        ? (info as { version: string }).version
        : null;
    return { state: 'ready', version, error: null };
  } catch (error) {
    return {
      state: 'failed',
      version: null,
      error: error instanceof Error ? error.message : '引擎状态读取失败',
    };
  }
};

/**
 * 读取本地桥受信扩展 ID
 * 优先环境变量，其次原生主机清单与既有已配对客户端
 * @param store 可信客户端存储
 * @returns 受信扩展 ID
 */
const readTrustedExtensionIds = async (
  store: TrustedClientStore,
): Promise<string[]> => {
  const env = (process as unknown as NodeJS.Process).env;
  const configured = parseTrustedExtensionIds(env[TRUSTED_EXTENSION_IDS_ENV]);
  if (configured.length > 0) {
    return configured;
  }
  const result = new Set(store.list().map((client) => client.extensionId));
  try {
    const status = await getNativeHostStatus();
    for (const browser of ['chrome', 'edge', 'firefox'] as const) {
      status.extensionIds[browser].forEach((id) => result.add(id));
    }
  } catch {
    // 原生主机未安装时保留既有客户端信任
  }
  return [...result];
};

/**
 * 启动本地下载桥
 * 重复调用安全
 */
export const startDownloadBridge = async (): Promise<void> => {
  if (runtime) {
    return;
  }
  if (starting) {
    return starting;
  }
  starting = (async () => {
    const store = new TrustedClientStore({
      filePath: path.join(
        app.getPath('userData'),
        BRIDGE_DIRECTORY_NAME,
        CLIENTS_STORE_FILENAME,
      ),
    });
    await store.load();
    const trustedExtensionIds = await readTrustedExtensionIds(store);
    const pairing = new PairingService({ store, trustedExtensionIds });
    const server = new DownloadBridgeServer({
      store,
      pairing,
      submitter: createAria2Submitter({
        allowPrivateHosts:
          (process as unknown as NodeJS.Process).env
            .YUNA_DOWNLOAD_BRIDGE_ALLOW_PRIVATE === '1',
      }),
      receipts: createSubmitReceiptStore(),
      tasks: createBridgeTaskController({
        getClient: () =>
          Aria2Application.engineClient as unknown as
            | BridgeTaskEngineClient
            | undefined,
        getMediaDownloader: getSharedMediaDownloader,
      }),
      getEngineStatus: readEngineStatus,
    });
    await server.start();
    runtime = { server, store, pairing };
    // info 扩展升级后由能力侧请求重载：注册到轻量出口，避免能力模块依赖桥接实现
    registerExtensionReloadSender(() => runtime?.server.reloadExtensions() ?? 0);
  })();
  try {
    await starting;
  } finally {
    starting = null;
  }
};

/**
 * 停止本地下载桥
 */
export const stopDownloadBridge = async (): Promise<void> => {
  const current = runtime;
  runtime = null;
  registerExtensionReloadSender(null);
  disposeSharedMediaDownloader();
  if (!current) {
    return;
  }
  await current.server.stop();
};

/**
 * 获取桥接运行时
 * @returns 运行时或 null
 */
export const getDownloadBridgeRuntime = (): DownloadBridgeRuntime | null =>
  runtime;

/**
 * 获取桥接健康状态
 * @returns 健康信息
 */
export const getDownloadBridgeHealth = (): BridgeHealthInfo => {
  if (!runtime) {
    return {
      running: false,
      port: null,
      address: null,
      wsUrl: null,
      protocolVersion: 1,
      clientCount: 0,
      connectedCount: 0,
    };
  }
  return runtime.server.getHealth();
};
