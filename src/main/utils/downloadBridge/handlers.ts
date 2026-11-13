import type { LogicFuncProps } from '../nodeServer/router';
import { BridgeError } from './errors';
import { asRecord, readString } from './httpHelpers';
import {
  getDownloadBridgeHealth,
  getDownloadBridgeRuntime,
} from './index';
import type {
  BridgeHealthInfo,
  ClientsListResult,
  DownloadSubmitResult,
  PairStartResult,
  PairStatusResult,
  StoredTrustedClient,
} from './types';

/** 配对创建响应 */
export interface BridgePairStartResponse {
  /** 配对信息 */
  pair: PairStartResult;
  /** 桥接状态 */
  bridge: BridgeHealthInfo;
}

/** 配对状态响应 */
export interface BridgePairStatusResponse {
  /** 当前配对状态 */
  pair: PairStatusResult | null;
  /** 桥接状态 */
  bridge: BridgeHealthInfo;
}

/** 撤销响应 */
export interface BridgeRevokeResponse {
  /** 是否成功 */
  ok: boolean;
  /** 客户端标识 */
  clientId: string;
  /** 桥接状态 */
  bridge: BridgeHealthInfo;
}

/** 本地受信请求头名称 */
const LOCAL_BRIDGE_HEADER = 'x-yuna-bridge-local';

/**
 * 校验请求来自本地受信入口
 * 自定义头会触发浏览器预检，而主服务未放行该头，避免网页 CSRF
 * @param props 路由参数
 */
const assertLocalRequest = (props: LogicFuncProps<unknown, unknown>): void => {
  if (props.requestBody.get(LOCAL_BRIDGE_HEADER) !== '1') {
    throw new BridgeError('origin-rejected', '请求来源未被信任', 403);
  }
};

/**
 * 获取运行中的桥接服务
 * @returns 桥接服务
 */
const requireServer = () => {
  const runtime = getDownloadBridgeRuntime();
  if (!runtime) {
    throw new BridgeError('bridge-unavailable', '本地下载桥尚未启动', 503);
  }
  return runtime.server;
};

/**
 * 创建配对码
 * @param props 路由参数
 * @returns 配对信息与桥接状态
 */
export const downloadBridgePairStart = async (
  props: LogicFuncProps<unknown, unknown>,
): Promise<BridgePairStartResponse> => {
  assertLocalRequest(props);
  const server = requireServer();
  return {
    pair: server.startPairing(),
    bridge: server.getHealth(),
  };
};

/**
 * 查询或确认配对
 * @param props 路由参数
 * @returns 配对状态
 */
export const downloadBridgePairStatus = async (
  props: LogicFuncProps<unknown, unknown>,
): Promise<BridgePairStatusResponse> => {
  assertLocalRequest(props);
  const server = requireServer();
  const body = props.requestBody.body ? asRecord(props.requestBody.body) : {};
  const pairId = readString(body, 'pairId');
  const decision = readString(body, 'decision');
  if (decision) {
    if (!pairId || (decision !== 'approve' && decision !== 'deny')) {
      throw new BridgeError('protocol', '配对确认参数不合法', 400);
    }
    const pair = await server.decidePair(pairId, decision === 'approve');
    return { pair, bridge: server.getHealth() };
  }
  const pair = pairId
    ? await server.getPairStatus(pairId)
    : await server.getPairStatus();
  return { pair, bridge: server.getHealth() };
};

/**
 * 查询可信扩展列表
 * @param props 路由参数
 * @returns 客户端列表
 */
export const downloadBridgeClientsList = async (
  props: LogicFuncProps<unknown, unknown>,
): Promise<ClientsListResult> => {
  assertLocalRequest(props);
  const server = requireServer();
  return server.listClients();
};

/**
 * 撤销可信扩展
 * @param props 路由参数
 * @returns 撤销结果
 */
export const downloadBridgeClientsRevoke = async (
  props: LogicFuncProps<unknown, unknown>,
): Promise<BridgeRevokeResponse> => {
  assertLocalRequest(props);
  const server = requireServer();
  const body = asRecord(props.requestBody.body);
  const clientId = readString(body, 'clientId') ?? '';
  if (!clientId) {
    throw new BridgeError('protocol', '缺少客户端标识', 400);
  }
  const ok = await server.revokeClient(clientId);
  return { ok, clientId, bridge: server.getHealth() };
};

/**
 * 应用侧提交下载
 * 保持与扩展提交相同的白名单校验，仅用于本地受信入口
 * @param props 路由参数
 * @returns 提交结果
 */
export const downloadBridgeSubmit = async (
  props: LogicFuncProps<unknown, unknown>,
): Promise<DownloadSubmitResult> => {
  assertLocalRequest(props);
  const server = requireServer();
  const body = asRecord(props.requestBody.body);
  const localClient: StoredTrustedClient = {
    id: 'local-app',
    browser: 'chromium',
    extensionId: 'local-app',
    installationId: 'local-app',
    origin: 'app://yuna',
    tokenHash: '',
    createdAt: 0,
    lastSeenAt: 0,
  };
  return server.submitDownload(localClient, body);
};

export {
  downloadBridgeNativeHostInstall,
  downloadBridgeNativeHostStatus,
  downloadBridgeNativeHostUninstall,
} from './nativeHost/handlers';

/**
 * 读取桥接状态
 * @param props 路由参数
 * @returns 桥接状态
 */
export const downloadBridgeHealth = async (
  props: LogicFuncProps<unknown, unknown>,
): Promise<{
  app: 'yuna-download-bridge';
  pairing: string;
  authenticated: false;
} & BridgeHealthInfo> => {
  assertLocalRequest(props);
  const runtime = getDownloadBridgeRuntime();
  return {
    ...getDownloadBridgeHealth(),
    app: 'yuna-download-bridge',
    pairing: runtime?.server.getPairingPhase() ?? 'idle',
    authenticated: false,
  };
};
