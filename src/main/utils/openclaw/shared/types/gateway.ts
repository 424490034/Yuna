// Shared types for Gateway health/status
// Stub: full types from ClawX v0.5.0

export interface GatewayHealth {
  status: 'healthy' | 'degraded' | 'unhealthy';
  uptime?: number;
  version?: string;
  lastCheck?: string;
}

export interface GatewayStatus {
  connected: boolean;
  health?: GatewayHealth;
  error?: string;
}

export interface GatewayRuntimePayload {
  event: string;
  data: unknown;
  timestamp: string;
}

export interface GatewayRuntimeRecord {
  id: string;
  type: string;
  payload: unknown;
  timestamp: string;
}

export type GatewayNotification = Record<string, unknown>;