import path from 'node:path';
import fs from 'node:fs/promises';
import { getGatewayManager } from '../../nodeServer/server/openclaw/instance';
import { listAgentsSnapshot } from '../../openclaw/utils/agent-config';
import type { AgentSummary } from '../../openclaw/utils/agent-config';
import { ConfigService } from '../../nodeServer/server/ai/aiKK/services/configService';
import { DeployService } from '../../nodeServer/server/ai/aiKK/services/deployService';
import { ModelSwitchService } from '../../nodeServer/server/ai/aiKK/services/modelService';
import { VoiceConfigStore } from '../../nodeServer/server/ai/aiKK/services/voiceConfigStore';
import { AIKKRuntimeStore } from '../stores/aikkRuntimeStore';
import { AIKKDesktopWindowService } from './AIKKDesktopWindowService';
import { AIKKNotificationBridgeService } from './AIKKNotificationBridgeService';
import { AIKKRecordingSessionService } from './AIKKRecordingSessionService';
import type {
  AIKKAgentDiagnostic,
  AIKKDeployDiagnostic,
  AIKKDiagnosticSnapshot,
  AIKKGatewayDiagnostic,
  AIKKGatewayHealthState,
  AIKKModelDiagnostic,
} from '../types/diagnostic';
import type { AIKKGuardianDiagnostic, AIKKGuardianState } from '../types/guardian';
import type { AIKKServiceDiagnostic, AIKKServiceState } from '../types/service';

export class AIKKDiagnosticService {
  /** 单例实例 */
  private static instance: AIKKDiagnosticService;

  private constructor() {}

  /** 获取单例实例 */
  static getInstance(): AIKKDiagnosticService {
    if (!AIKKDiagnosticService.instance) {
      AIKKDiagnosticService.instance = new AIKKDiagnosticService();
    }
    return AIKKDiagnosticService.instance;
  }

  /** 获取诊断快照 */
  async getStatus(): Promise<AIKKDiagnosticSnapshot> {
    const [gateway, guardian, service, agent, deploy, model] = await Promise.all([
      this.getGatewayDiagnostic(),
      this.getGuardianDiagnostic(),
      this.getServiceDiagnostic(),
      this.getAgentDiagnostic(),
      this.getDeployDiagnostic(),
      this.getModelDiagnostic(),
    ]);
    const runtimeStore = AIKKRuntimeStore.getInstance();
    const notifyStatus = AIKKNotificationBridgeService.getInstance().getStatus();
    const voiceConfig = VoiceConfigStore.getInstance().getConfig();

    return {
      gateway,
      guardian,
      service,
      agent,
      queue: runtimeStore.getQueueSnapshot(),
      desktop: AIKKDesktopWindowService.getInstance().getStatus(),
      notify: notifyStatus,
      deploy,
      model,
      voice: {
        enabled: voiceConfig.enabled,
        engine: voiceConfig.engine,
        error: null,
      },
      screenshot: {
        available: true,
        error: null,
      },
      recording: AIKKRecordingSessionService.getInstance().getStatus(),
      updatedAt: Date.now(),
    };
  }

  /** 获取失败兜底诊断快照 */
  getFallbackStatus(errorMessage: string): AIKKDiagnosticSnapshot {
    return {
      gateway: {
        connected: false,
        state: 'unknown',
        port: null,
        pid: null,
        healthState: 'unknown',
        error: errorMessage,
      },
      guardian: this.getFallbackGuardianDiagnostic(errorMessage),
      service: this.getFallbackServiceDiagnostic(errorMessage),
      agent: {
        configuredAgentId: null,
        effectiveAgentId: null,
        agentName: null,
        agentAvailable: false,
        sessionKey: null,
        sessionKeyAvailable: false,
        isDefaultAgent: false,
        workspace: null,
        agentDir: null,
        error: errorMessage,
      },
      queue: AIKKRuntimeStore.getInstance().getQueueSnapshot(),
      desktop: AIKKDesktopWindowService.getInstance().getStatus(),
      notify: AIKKNotificationBridgeService.getInstance().getStatus(),
      deploy: {
        status: null,
        workspaceDir: null,
        hasAgentsMd: false,
        hasSoulMd: false,
        hasUserMd: false,
        hasHeartbeatMd: false,
        hasDesktopBridge: false,
        error: errorMessage,
      },
      model: {
        current: null,
        error: errorMessage,
      },
      voice: {
        enabled: false,
        engine: null,
        error: errorMessage,
      },
      screenshot: {
        available: false,
        error: errorMessage,
      },
      recording: AIKKRecordingSessionService.getInstance().getStatus(),
      updatedAt: Date.now(),
    };
  }

  /** 获取 Gateway 诊断 */
  private getGatewayDiagnostic(): AIKKGatewayDiagnostic {
    try {
      const manager = getGatewayManager();
      const status = manager.getStatus();
      const capability = manager.getCapabilitySnapshot();
      return {
        connected: manager.isConnected(),
        state: status.state,
        port: status.port ?? null,
        pid: status.pid ?? null,
        healthState: this.normalizeGatewayHealthState(capability.summary?.state ?? 'unknown'),
        error: status.error ?? null,
      };
    } catch (error) {
      return {
        connected: false,
        state: 'unknown',
        port: null,
        pid: null,
        healthState: 'unknown',
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /** 获取 Guardian 诊断 */
  private getGuardianDiagnostic(): AIKKGuardianDiagnostic {
    try {
      const manager = getGatewayManager();
      const status = manager.getStatus();
      const capability = manager.getCapabilitySnapshot();
      const restart = manager.getRestartObservability();
      const lastProbe = capability.core.lastProbe;
      const diagnostics = capability.diagnostics;
      const lastErrorAt = diagnostics.lastRpcFailureAt
        ?? diagnostics.lastHeartbeatTimeoutAt
        ?? diagnostics.lastSocketCloseAt
        ?? null;

      return {
        enabled: true,
        state: this.normalizeGuardianState(capability.summary?.state, status.state),
        consecutiveFailures: Math.max(
          capability.summary?.consecutiveHeartbeatMisses ?? 0,
          diagnostics.consecutiveRpcFailures,
          lastProbe?.ok === false ? 1 : 0,
        ),
        lastCheckAt: lastProbe?.checkedAt ?? null,
        lastHealthyAt: capability.summary?.lastAliveAt ?? null,
        lastErrorAt,
        lastError: lastProbe?.error ?? status.error ?? null,
        restartSuppressedTotal: restart.suppressed_total,
        restartExecutedTotal: restart.executed_total,
        restartCircuitOpenUntil: restart.circuit_open_until || null,
        healthReasons: capability.summary?.reasons ?? [],
        managedBy: 'GatewayManager',
      };
    } catch (error) {
      return this.getFallbackGuardianDiagnostic(error instanceof Error ? error.message : String(error));
    }
  }

  /** 获取 Service 诊断 */
  private getServiceDiagnostic(): AIKKServiceDiagnostic {
    try {
      const manager = getGatewayManager();
      const status = manager.getStatus();
      const capability = manager.getCapabilitySnapshot();
      const lastProbe = capability.core.lastProbe;
      const diagnostics = capability.diagnostics;

      return {
        name: 'openclaw-gateway',
        state: this.normalizeServiceState(status.state, status.error),
        pid: status.pid ?? null,
        port: status.port ?? null,
        uptime: status.uptime ?? null,
        connectedAt: status.connectedAt ?? null,
        gatewayReady: status.gatewayReady === true,
        transportConnected: capability.core.transport === 'connected',
        rpcRouter: capability.core.rpcRouter,
        lastProbeAt: lastProbe?.checkedAt ?? null,
        lastProbeOk: lastProbe?.ok ?? null,
        lastProbeError: lastProbe?.error ?? null,
        lastRpcSuccessAt: diagnostics.lastRpcSuccessAt,
        lastRpcFailureAt: diagnostics.lastRpcFailureAt,
        lastRpcFailureMethod: diagnostics.lastRpcFailureMethod,
        lastSocketCloseAt: diagnostics.lastSocketCloseAt ?? null,
        lastSocketCloseCode: diagnostics.lastSocketCloseCode ?? null,
        error: status.error ?? null,
      };
    } catch (error) {
      return this.getFallbackServiceDiagnostic(error instanceof Error ? error.message : String(error));
    }
  }

  /** 获取 Agent 诊断 */
  private async getAgentDiagnostic(): Promise<AIKKAgentDiagnostic> {
    try {
      const config = ConfigService.getInstance().getConfig();
      const snapshot = await listAgentsSnapshot();
      const configuredAgentId = config.agentId || null;
      const effectiveAgentId = configuredAgentId ?? snapshot.defaultAgentId ?? null;
      const agent = this.findAgent(snapshot.agents, effectiveAgentId);
      const error = this.getAgentError(effectiveAgentId, agent);

      return {
        configuredAgentId,
        effectiveAgentId,
        agentName: agent?.name ?? null,
        agentAvailable: Boolean(agent),
        sessionKey: agent?.mainSessionKey ?? null,
        sessionKeyAvailable: Boolean(agent?.mainSessionKey),
        isDefaultAgent: Boolean(effectiveAgentId && effectiveAgentId === snapshot.defaultAgentId),
        workspace: agent?.workspace ?? null,
        agentDir: agent?.agentDir ?? null,
        error,
      };
    } catch (error) {
      return {
        configuredAgentId: null,
        effectiveAgentId: null,
        agentName: null,
        agentAvailable: false,
        sessionKey: null,
        sessionKeyAvailable: false,
        isDefaultAgent: false,
        workspace: null,
        agentDir: null,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /** 获取部署诊断 */
  private async getDeployDiagnostic(): Promise<AIKKDeployDiagnostic> {
    try {
      const deployStatus = await DeployService.getInstance().getDeployStatus();
      const heartbeatPath = path.join(deployStatus.workspaceDir, 'HEARTBEAT.md');
      const bridgePath = path.join(deployStatus.workspaceDir, 'desktop-bridge.js');
      const [hasHeartbeatMd, hasDesktopBridge] = await Promise.all([
        this.fileExists(heartbeatPath),
        this.fileExists(bridgePath),
      ]);
      return {
        status: deployStatus.status,
        workspaceDir: deployStatus.workspaceDir,
        hasAgentsMd: deployStatus.hasAgentsMd,
        hasSoulMd: deployStatus.hasSoulMd,
        hasUserMd: deployStatus.hasUserMd,
        hasHeartbeatMd,
        hasDesktopBridge,
        error: null,
      };
    } catch (error) {
      return {
        status: null,
        workspaceDir: null,
        hasAgentsMd: false,
        hasSoulMd: false,
        hasUserMd: false,
        hasHeartbeatMd: false,
        hasDesktopBridge: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /** 获取模型诊断 */
  private async getModelDiagnostic(): Promise<AIKKModelDiagnostic> {
    try {
      const result = await ModelSwitchService.getInstance().getCurrent();
      return {
        current: result.model,
        error: result.error,
      };
    } catch (error) {
      return {
        current: null,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /** 查找 Agent */
  private findAgent(agents: AgentSummary[], agentId: string | null): AgentSummary | null {
    if (!agentId) {
      return null;
    }
    return agents.find((agent) => agent.id === agentId) ?? null;
  }

  /** 获取 Agent 错误 */
  private getAgentError(agentId: string | null, agent: AgentSummary | null): string | null {
    if (!agentId) {
      return '未找到有效 Agent';
    }
    if (!agent) {
      return `未找到 Agent ${agentId}`;
    }
    if (!agent.mainSessionKey) {
      return `未找到 Agent ${agentId} 的 sessionKey`;
    }
    return null;
  }

  /** 标准化 Gateway 健康状态 */
  private normalizeGatewayHealthState(state: string): AIKKGatewayHealthState {
    if (state === 'healthy' || state === 'degraded' || state === 'unresponsive') {
      return state;
    }
    return 'unknown';
  }

  /** 标准化 Guardian 健康状态 */
  private normalizeGuardianState(summaryState: string | undefined, serviceState: string): AIKKGuardianState {
    if (summaryState === 'healthy' || summaryState === 'degraded' || summaryState === 'unresponsive') {
      return summaryState;
    }
    if (serviceState === 'stopped') {
      return 'disabled';
    }
    return 'unknown';
  }

  /** 标准化服务状态 */
  private normalizeServiceState(state: string, error?: string): AIKKServiceState {
    if (state === 'running' || state === 'starting' || state === 'stopped') {
      return state;
    }
    if (state === 'reconnecting') {
      return 'starting';
    }
    if (state === 'error' || error) {
      return 'error';
    }
    return 'unknown';
  }

  /** 获取 Guardian 兜底诊断 */
  private getFallbackGuardianDiagnostic(errorMessage: string): AIKKGuardianDiagnostic {
    return {
      enabled: false,
      state: 'unknown',
      consecutiveFailures: 0,
      lastCheckAt: null,
      lastHealthyAt: null,
      lastErrorAt: Date.now(),
      lastError: errorMessage,
      restartSuppressedTotal: null,
      restartExecutedTotal: null,
      restartCircuitOpenUntil: null,
      healthReasons: [errorMessage],
      managedBy: 'GatewayManager',
    };
  }

  /** 获取 Service 兜底诊断 */
  private getFallbackServiceDiagnostic(errorMessage: string): AIKKServiceDiagnostic {
    return {
      name: 'openclaw-gateway',
      state: 'unknown',
      pid: null,
      port: null,
      uptime: null,
      connectedAt: null,
      gatewayReady: false,
      transportConnected: false,
      rpcRouter: 'unknown',
      lastProbeAt: null,
      lastProbeOk: null,
      lastProbeError: errorMessage,
      lastRpcSuccessAt: null,
      lastRpcFailureAt: null,
      lastRpcFailureMethod: null,
      lastSocketCloseAt: null,
      lastSocketCloseCode: null,
      error: errorMessage,
    };
  }

  /** 检查文件是否存在 */
  private async fileExists(filePath: string): Promise<boolean> {
    try {
      await fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }
}
