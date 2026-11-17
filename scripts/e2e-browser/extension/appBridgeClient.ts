// info 应用本地桥客户端：带 /api 前缀与本地受信头调用 nodeServer 路由
import { NodeIPCServerUrl } from '../../../src/main/utils/nodeServer/consts/router';
import type {
  BridgeHealthInfo,
  PairStartResult,
  PairStatusResult,
  TrustedClientInfo,
} from '../../../src/main/utils/downloadBridge/types';
import type {
  NativeHostBrowser,
  NativeHostInstallResult,
  NativeHostStatus,
  NativeHostUninstallResult,
} from '../../../src/main/utils/downloadBridge/nativeHost/types';

// info 本地受信请求头（与应用内渲染进程一致）
const LOCAL_BRIDGE_HEADERS = { 'x-yuna-bridge-local': '1' };

// info 默认请求超时
const REQUEST_TIMEOUT_MS = 30_000;

// info 桥健康结果（nodeServer 额外附加字段）
export interface BridgeHealthResult extends BridgeHealthInfo {
  // info 应用标识
  app: string;
  // info 配对阶段
  pairing: string;
  // info 当前请求是否已认证
  authenticated: boolean;
}

// info 配对创建响应
export interface PairStartResponse {
  // info 配对信息
  pair: PairStartResult;
  // info 桥状态
  bridge: BridgeHealthInfo;
}

// info 配对状态响应
export interface PairStatusResponse {
  // info 当前配对状态
  pair: PairStatusResult | null;
  // info 桥状态
  bridge: BridgeHealthInfo;
}

// info 客户端列表响应
export interface ClientsListResponse {
  // info 可信客户端
  clients: TrustedClientInfo[];
  // info 桥状态
  bridge: BridgeHealthInfo;
}

// info 撤销响应
export interface RevokeResponse {
  // info 是否成功
  ok: boolean;
  // info 客户端标识
  clientId: string;
  // info 桥状态
  bridge: BridgeHealthInfo;
}

// info 应用偏好响应
export interface Aria2Preferences {
  // info 引擎全局选项
  system: Record<string, unknown>;
  // info 应用用户配置
  user: Record<string, unknown>;
}

// info 原生主机安装入参
export interface NativeHostInstallInput {
  // info 目标浏览器
  browsers: NativeHostBrowser[];
  // info 各浏览器扩展标识
  extensionIds: Partial<Record<NativeHostBrowser, string[]>>;
}

// info 配对状态查询入参
export interface PairStatusQuery {
  // info 配对会话 ID
  pairId?: string;
  // info 应用确认动作
  decision?: 'approve' | 'deny';
}

// info 应用本地桥客户端
export interface AppBridgeClient {
  // info 读取桥健康
  health(): Promise<BridgeHealthResult>;
  // info 创建配对码
  pairStart(): Promise<PairStartResponse>;
  // info 查询或确认配对
  pairStatus(query: PairStatusQuery): Promise<PairStatusResponse>;
  // info 批准配对
  approvePair(pairId: string): Promise<PairStatusResponse>;
  // info 拒绝配对
  denyPair(pairId: string): Promise<PairStatusResponse>;
  // info 列出可信客户端
  clientsList(): Promise<ClientsListResponse>;
  // info 撤销客户端
  clientsRevoke(clientId: string): Promise<RevokeResponse>;
  // info 读取原生主机状态
  nativeHostStatus(): Promise<NativeHostStatus>;
  // info 安装原生主机
  nativeHostInstall(input: NativeHostInstallInput): Promise<NativeHostInstallResult>;
  // info 卸载原生主机
  nativeHostUninstall(browsers: NativeHostBrowser[]): Promise<NativeHostUninstallResult>;
  // info 读取 Aria2 偏好
  loadAria2Preferences(): Promise<Aria2Preferences>;
  // info 保存 Aria2 偏好
  saveAria2Preference(preferences: Record<string, unknown>): Promise<void>;
  // info 读取下载目录
  readDownloadDir(): Promise<string | undefined>;
  // info 设置下载目录
  setDownloadDir(dir: string): Promise<void>;
}

/**
 * 创建应用本地桥客户端
 * @param options 连接参数
 * @returns 客户端
 */
export function createAppBridgeClient(options: {
  servePort: number;
  timeoutMs?: number;
}): AppBridgeClient {
  const baseUrl = `http://127.0.0.1:${options.servePort}/api`;
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;

  // info 发送 JSON POST 请求
  async function post<T>(route: string, body: unknown): Promise<T> {
    const response = await fetch(`${baseUrl}${route}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...LOCAL_BRIDGE_HEADERS,
      },
      body: JSON.stringify(body ?? {}),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(
        `POST ${route} 失败 ${response.status}: ${text.slice(0, 300)}`,
      );
    }
    if (!text) {
      return undefined as unknown as T;
    }
    try {
      return JSON.parse(text) as T;
    } catch {
      return text as unknown as T;
    }
  }

  const client: AppBridgeClient = {
    health: () => post<BridgeHealthResult>(NodeIPCServerUrl.DownloadBridgeHealth, {}),
    pairStart: () =>
      post<PairStartResponse>(NodeIPCServerUrl.DownloadBridgePairStart, {}),
    pairStatus: (query) =>
      post<PairStatusResponse>(NodeIPCServerUrl.DownloadBridgePairStatus, query),
    approvePair: (pairId) =>
      post<PairStatusResponse>(NodeIPCServerUrl.DownloadBridgePairStatus, {
        pairId,
        decision: 'approve',
      }),
    denyPair: (pairId) =>
      post<PairStatusResponse>(NodeIPCServerUrl.DownloadBridgePairStatus, {
        pairId,
        decision: 'deny',
      }),
    clientsList: () =>
      post<ClientsListResponse>(NodeIPCServerUrl.DownloadBridgeClientsList, {}),
    clientsRevoke: (clientId) =>
      post<RevokeResponse>(NodeIPCServerUrl.DownloadBridgeClientsRevoke, {
        clientId,
      }),
    nativeHostStatus: () =>
      post<NativeHostStatus>(NodeIPCServerUrl.DownloadBridgeNativeHostStatus, {}),
    nativeHostInstall: (input) =>
      post<NativeHostInstallResult>(
        NodeIPCServerUrl.DownloadBridgeNativeHostInstall,
        input,
      ),
    nativeHostUninstall: (browsers) =>
      post<NativeHostUninstallResult>(
        NodeIPCServerUrl.DownloadBridgeNativeHostUninstall,
        { browsers },
      ),
    loadAria2Preferences: () =>
      post<Aria2Preferences>(NodeIPCServerUrl.Aria2LoadPreferences, {}),
    saveAria2Preference: async (preferences) => {
      await post<void>(NodeIPCServerUrl.Aria2SavePreference, { preferences });
    },
    readDownloadDir: async () => {
      const preferences = await client.loadAria2Preferences();
      const dir = preferences.system.dir;
      return typeof dir === 'string' && dir.length > 0 ? dir : undefined;
    },
    setDownloadDir: async (dir) => {
      await client.saveAria2Preference({ system: { dir } });
    },
  };
  return client;
}
