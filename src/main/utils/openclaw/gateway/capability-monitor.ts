import type {
  GatewayDiagnosticsSnapshot,
  GatewayHealthSummary,
  GatewayStatus,
} from './manager';

/* 可探测的 Gateway 子系统能力名称 */
export type GatewayCapabilityName = 'openclawHealth' | 'openclawStatus' | 'channels' | 'memory';

/* 单个能力探测结果 */
export interface GatewayCapabilityProbe {
  state: 'unknown' | 'healthy' | 'degraded';
  checkedAt?: number;
  durationMs?: number;
  error?: string;
  payload?: unknown;
}

/* 核心探测结果 */
export interface GatewayCoreProbe {
  ok: boolean;
  checkedAt: number;
  durationMs?: number;
  error?: string;
}

/* 能力快照：综合所有子系统状态 */
export interface GatewayCapabilitySnapshot {
  core: {
    process: GatewayStatus['state'];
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

/* 格式化错误信息 */
function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/* 从成功 payload 构建能力探测结果 */
function capabilityFromPayload(payload: unknown, checkedAt = Date.now()): GatewayCapabilityProbe {
  return {
    state: 'healthy',
    checkedAt,
    payload,
  };
}

/* 从错误构建能力探测结果 */
function capabilityFromError(error: unknown, checkedAt = Date.now()): GatewayCapabilityProbe {
  return {
    state: 'degraded',
    checkedAt,
    error: formatError(error),
  };
}

/* 未知状态常量 */
const UNKNOWN_CAPABILITY: GatewayCapabilityProbe = { state: 'unknown' };

/* Gateway 能力监控器：跟踪各子系统健康状态 */
export class GatewayCapabilityMonitor {
  private openclawHealth: GatewayCapabilityProbe = UNKNOWN_CAPABILITY;
  private openclawStatus: GatewayCapabilityProbe = UNKNOWN_CAPABILITY;
  private presence: GatewayCapabilityProbe = UNKNOWN_CAPABILITY;
  private channels: GatewayCapabilityProbe = UNKNOWN_CAPABILITY;
  private memory: GatewayCapabilityProbe = UNKNOWN_CAPABILITY;
  private lastCoreProbe: GatewayCoreProbe | undefined;

  /* 记录 openclawHealth 成功 */
  recordOpenClawHealth(payload: unknown): void {
    this.openclawHealth = capabilityFromPayload(payload);
  }

  /* 记录 openclawStatus 成功 */
  recordOpenClawStatus(payload: unknown): void {
    this.openclawStatus = capabilityFromPayload(payload);
  }

  /* 记录 presence 成功 */
  recordPresence(payload: unknown): void {
    this.presence = capabilityFromPayload(payload);
  }

  /* 记录核心探测结果 */
  recordCoreProbe(probe: GatewayCoreProbe): void {
    this.lastCoreProbe = probe;
  }

  /* 记录指定能力探测成功 */
  recordCapabilitySuccess(name: GatewayCapabilityName, payload: unknown, durationMs?: number): void {
    const probe: GatewayCapabilityProbe = {
      state: 'healthy',
      checkedAt: Date.now(),
      durationMs,
      payload,
    };
    this.setCapability(name, probe);
  }

  /* 记录指定能力探测失败 */
  recordCapabilityFailure(name: GatewayCapabilityName, error: unknown, durationMs?: number): void {
    const probe = capabilityFromError(error);
    probe.durationMs = durationMs;
    this.setCapability(name, probe);
  }

  /* 重置所有能力探测结果 */
  reset(): void {
    this.openclawHealth = UNKNOWN_CAPABILITY;
    this.openclawStatus = UNKNOWN_CAPABILITY;
    this.presence = UNKNOWN_CAPABILITY;
    this.channels = UNKNOWN_CAPABILITY;
    this.memory = UNKNOWN_CAPABILITY;
    this.lastCoreProbe = undefined;
  }

  /* 构建当前能力快照 */
  buildSnapshot(params: {
    status: GatewayStatus;
    transportConnected: boolean;
    diagnostics: GatewayDiagnosticsSnapshot;
    summary?: GatewayHealthSummary;
  }): GatewayCapabilitySnapshot {
    return {
      core: {
        process: params.status.state,
        transport: params.transportConnected ? 'connected' : 'disconnected',
        rpcRouter: this.lastCoreProbe?.ok === false
          ? 'blocked'
          : params.status.gatewayReady === true || this.lastCoreProbe?.ok === true
            ? 'ready'
            : 'unknown',
        lastProbe: this.lastCoreProbe,
      },
      openclawHealth: this.openclawHealth,
      openclawStatus: this.openclawStatus,
      presence: this.presence,
      channels: this.channels,
      memory: this.memory,
      diagnostics: params.diagnostics,
      summary: params.summary,
    };
  }

  /* 设置指定能力的探测结果 */
  private setCapability(name: GatewayCapabilityName, probe: GatewayCapabilityProbe): void {
    if (name === 'openclawHealth') {
      this.openclawHealth = probe;
    } else if (name === 'openclawStatus') {
      this.openclawStatus = probe;
    } else if (name === 'channels') {
      this.channels = probe;
    } else if (name === 'memory') {
      this.memory = probe;
    }
  }
}
