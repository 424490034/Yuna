/**
 * Gateway Type Definitions
 * Types for Gateway communication and data structures
 */

/**
 * Gateway connection status
 */
export interface GatewayCapabilityProbe {
  state: 'unknown' | 'healthy' | 'degraded';
  checkedAt?: number;
  durationMs?: number;
  error?: string;
  payload?: unknown;
}

export interface GatewayCoreProbe {
  ok: boolean;
  checkedAt: number;
  durationMs?: number;
  error?: string;
}

export interface GatewayDiagnosticsSnapshot {
  consecutiveHeartbeatMisses: number;
  lastAliveAt: number | null;
  lastRpcSuccessAt: number | null;
  lastRpcFailureAt: number | null;
  lastRpcFailureMethod: string | null;
  lastHeartbeatTimeoutAt?: number;
  lastSocketCloseAt?: number;
  lastSocketCloseCode?: number;
  consecutiveRpcFailures: number;
}

export interface GatewayHealthSummary {
  state: 'healthy' | 'degraded' | 'unresponsive';
  reasons: string[];
  consecutiveHeartbeatMisses: number;
  lastAliveAt: number | null;
  lastRpcSuccessAt: number | null;
  lastRpcFailureAt: number | null;
  lastRpcFailureMethod: string | null;
  lastChannelsStatusOkAt?: number;
  lastChannelsStatusFailureAt?: number;
}

export interface GatewayCapabilitySnapshot {
  core: {
    process: 'stopped' | 'starting' | 'running' | 'error' | 'reconnecting';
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
}

export interface GatewayStatus {
  state: 'stopped' | 'starting' | 'running' | 'error' | 'reconnecting';
  port: number;
  pid?: number;
  uptime?: number;
  error?: string;
  connectedAt?: number;
  version?: string;
  reconnectAttempts?: number;
  /** Gateway 内部子系统是否已就绪 */
  gatewayReady?: boolean;
  snapshot?: GatewayCapabilitySnapshot;
}

/**
 * Gateway RPC response
 */
export interface GatewayRpcResponse<T = unknown> {
  success: boolean;
  result?: T;
  error?: string;
}

/**
 * Gateway health check response
 */
export interface GatewayHealth {
  ok: boolean;
  error?: string;
  uptime?: number;
  version?: string;
  status?: GatewayStatus;
  snapshot?: GatewayCapabilitySnapshot;
}

/**
 * Gateway notification (server-initiated event)
 */
export interface GatewayNotification {
  method: string;
  params?: unknown;
}

/**
 * Provider configuration
 */
export interface ProviderConfig {
  id: string;
  name: string;
  type: 'openai' | 'anthropic' | 'ollama' | 'custom';
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  enabled: boolean;
}
