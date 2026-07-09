import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

type GatewayCapabilityProbe = {
  state: 'unknown' | 'healthy' | 'degraded';
  checkedAt?: number;
  durationMs?: number;
  error?: string;
  payload?: unknown;
};

type GatewayCoreProbe = {
  ok: boolean;
  checkedAt: number;
  durationMs?: number;
  error?: string;
};

type GatewayDiagnosticsSnapshot = {
  consecutiveHeartbeatMisses: number;
  lastAliveAt: number | null;
  lastRpcSuccessAt: number | null;
  lastRpcFailureAt: number | null;
  lastRpcFailureMethod: string | null;
  lastHeartbeatTimeoutAt?: number;
  lastSocketCloseAt?: number;
  lastSocketCloseCode?: number;
  consecutiveRpcFailures: number;
};

type GatewayHealthSummary = {
  state: 'healthy' | 'degraded' | 'unresponsive';
  reasons: string[];
  consecutiveHeartbeatMisses: number;
  lastAliveAt: number | null;
  lastRpcSuccessAt: number | null;
  lastRpcFailureAt: number | null;
  lastRpcFailureMethod: string | null;
  lastChannelsStatusOkAt?: number;
  lastChannelsStatusFailureAt?: number;
};

type GatewayCapabilitySnapshot = {
  core: {
    process: 'running' | 'stopped' | 'error' | 'starting' | 'reconnecting';
    transport: 'connected' | 'disconnected';
    rpcRouter: 'unknown' | 'ready' | 'blocked';
    lastProbe?: GatewayCoreProbe;
  };
  openclawHealth: GatewayCapabilityProbe;
  openclawStatus: GatewayCapabilityProbe;
  presence: GatewayCapabilityProbe;
  channels: GatewayCapabilityProbe;
  memory: GatewayCapabilityProbe;
  diagnostics: GatewayDiagnosticsSnapshot;
  summary?: GatewayHealthSummary;
};

type GatewayStatus = {
  state: 'running' | 'stopped' | 'error' | 'starting' | 'reconnecting';
  port?: number;
  pid?: number;
  error?: string;
  connectedAt?: number;
  uptime?: number;
  version?: string;
  reconnectAttempts?: number;
  gatewayReady?: boolean;
  snapshot?: GatewayCapabilitySnapshot;
};

type GatewayInfo = {
  wsUrl: string | null;
  token: string;
  port: number;
  status?: GatewayStatus;
  snapshot?: GatewayCapabilitySnapshot;
};

type ControlUiResponse = {
  success: boolean;
  url?: string;
  token?: string;
  port?: number;
  error?: string;
};

type GatewayActionResponse = {
  success: boolean;
  error?: string;
};

type GatewayHealthResponse = {
  ok: boolean;
  error?: string;
  uptime?: number;
  status?: GatewayStatus;
  snapshot?: GatewayCapabilitySnapshot;
};

export type {
  GatewayStatus,
  GatewayInfo,
  ControlUiResponse,
  GatewayActionResponse,
  GatewayHealthResponse,
};

/* 获取 Gateway 状态（手动触发） */
export const useGatewayStatus = () =>
  useRequest<GatewayStatus>(
    {
      url: NodeIPCServerUrl.OpenClawGatewayStatus,
      method: 'get',
    },
    { manual: true },
  );

/* 获取 Gateway 信息 */
export const useGatewayInfo = () =>
  useRequest<GatewayInfo>({
    url: NodeIPCServerUrl.OpenClawGatewayInfo,
    method: 'get',
  });

/* 获取 Gateway 控制台 UI */
export const useGatewayControlUi = () =>
  useRequest<ControlUiResponse>({
    url: NodeIPCServerUrl.OpenClawGatewayControlUI,
    method: 'get',
  });

/* 启动 Gateway（手动触发） */
export const useGatewayStart = () =>
  useRequest<GatewayActionResponse>(
    {
      url: NodeIPCServerUrl.OpenClawGatewayStart,
      method: 'post',
    },
    { manual: true },
  );

/* 停止 Gateway（手动触发） */
export const useGatewayStop = () =>
  useRequest<GatewayActionResponse>(
    {
      url: NodeIPCServerUrl.OpenClawGatewayStop,
      method: 'post',
    },
    { manual: true },
  );

/* 重启 Gateway（手动触发） */
export const useGatewayRestart = () =>
  useRequest<GatewayActionResponse>(
    {
      url: NodeIPCServerUrl.OpenClawGatewayRestart,
      method: 'post',
    },
    { manual: true },
  );

/* Gateway 健康检查（手动触发） */
export const useGatewayHealth = () =>
  useRequest<GatewayHealthResponse>(
    {
      url: NodeIPCServerUrl.OpenClawGatewayHealth,
      method: 'get',
    },
    { manual: true },
  );
