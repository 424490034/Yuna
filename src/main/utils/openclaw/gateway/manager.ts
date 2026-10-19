/**
 * Gateway Process Manager
 * Manages the OpenClaw Gateway process lifecycle
 */
import { app, powerMonitor } from 'electron';
import path from 'path';
import net from 'net';
import { EventEmitter } from 'events';
import WebSocket from 'ws';
import { PORTS } from '../utils/config';
import { JsonRpcNotification, isNotification, isResponse } from './protocol';
import { logger } from '../utils/logger';
import {
  loadOrCreateDeviceIdentity,
  type DeviceIdentity,
} from '../utils/device-identity';
import {
  DEFAULT_RECONNECT_CONFIG,
  isOpenClawFatalConfigExitCode,
  type ReconnectConfig,
  type GatewayLifecycleState,
  getReconnectScheduleDecision,
  getReconnectSkipReason,
} from './process-policy';
import {
  hasFatalRuntimeFailureSignal,
  hasInvalidConfigFailureSignal,
  hasStartupMigrationLockSignal,
} from './startup-recovery';
import {
  clearPendingGatewayRequests,
  rejectPendingGatewayRequest,
  resolvePendingGatewayRequest,
  type PendingGatewayRequest,
} from './request-store';
import {
  dispatchJsonRpcNotification,
  dispatchProtocolEvent,
} from './event-dispatch';
import { GatewayStateController } from './state';
import { prepareGatewayLaunchContext } from './config-sync';
import { connectGatewaySocket, waitForGatewayReady } from './ws-client';
import {
  findExistingGatewayProcess,
  runOpenClawDoctorRepair,
  terminateOwnedGatewayProcess,
  unloadLaunchctlGatewayService,
  waitForPortFree,
  warmupManagedPythonReadiness,
} from './supervisor';
import { GatewayConnectionMonitor } from './connection-monitor';
import {
  GatewayCapabilityMonitor,
  type GatewayCapabilityName,
  type GatewayCapabilitySnapshot,
} from './capability-monitor';
import {
  GatewayLifecycleController,
  LifecycleSupersededError,
} from './lifecycle-controller';
import { launchGatewayProcess } from './process-launcher';
import { GatewayRestartController } from './restart-controller';
import { GatewayRestartGovernor } from './restart-governor';
import { GatewayRecoveryController } from './recovery-controller';
import { GatewayCompactionActivity } from './compaction-activity';
import {
  cancelControlUiDeviceAutoApproval,
  scheduleControlUiDeviceAutoApproval,
} from '../utils/control-ui-device-pairing';
import {
  GATEWAY_CONTROL_PROBE_TIMEOUT_MS,
  GATEWAY_HEARTBEAT_INTERVAL_MS,
  GATEWAY_HEARTBEAT_MAX_MISSES,
  GATEWAY_HEARTBEAT_TIMEOUT_MS,
} from './recovery-budget';
import { getApprovalManager } from '../approval/manager';
import {
  classifyGatewayStderrMessage,
  GatewayStartupTraceCollector,
  recordGatewayStartupStderrLine,
} from './startup-stderr';
import { runGatewayStartupSequence } from './startup-orchestrator';
import { buildGatewayHealthSummary } from '../utils/gateway-health';
import { DeployService } from '../../nodeServer/server/ai/aiKK/services/deployService';
import { existsSync } from 'fs';
import { ensureMiseNodeReady } from '../../binary/binaryUnpacker';
import { getMiseNodeExecutablePath } from '../../binary/binaryEnv';

export type GatewayHealthState = 'healthy' | 'degraded' | 'unresponsive';

export type GatewayHealthSummary = {
  state: GatewayHealthState;
  reasons: string[];
  consecutiveHeartbeatMisses: number;
  lastAliveAt: number | null;
  lastRpcSuccessAt: number | null;
  lastRpcFailureAt: number | null;
  lastRpcFailureMethod: string | null;
  lastChannelsStatusOkAt?: number;
  lastChannelsStatusFailureAt?: number;
};

export type GatewayDiagnosticsSnapshot = {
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

export interface GatewayHealthReport {
  ok: boolean;
  error?: string;
  uptime?: number;
  version?: string;
  capabilities: GatewayCapabilitySnapshot;
}

function isCoreRpcMethod(method: string): boolean {
  return method === 'system-presence';
}

function isTransportRpcFailure(method: string, error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes('RPC timeout:')
    ? isCoreRpcMethod(method)
    : message.includes('Gateway not connected')
      || message.includes('Gateway stopped')
      || message.includes('Failed to send RPC request:');
}

function classifyCapabilityMethod(method: string): GatewayCapabilityName | null {
  if (method === 'health') return 'openclawHealth';
  if (method === 'status') return 'openclawStatus';
  if (method === 'channels.status') return 'channels';
  if (method.startsWith('doctor.memory.')) return 'memory';
  return null;
}

export interface GatewayStatus {
  state: GatewayLifecycleState;
  port: number;
  pid?: number;
  uptime?: number;
  error?: string;
  connectedAt?: number;
  version?: string;
  reconnectAttempts?: number;
  /** 标记 Gateway 内部子系统（skills/plugins/channels）是否已就绪 */
  gatewayReady?: boolean;
}

/**
 * Gateway Manager Events
 */
export interface GatewayManagerEvents {
  status: (status: GatewayStatus) => void;
  message: (message: unknown) => void;
  notification: (notification: JsonRpcNotification) => void;
  exit: (code: number | null) => void;
  error: (error: Error) => void;
  'channel:status': (data: { channelId: string; status: string }) => void;
  'chat:message': (data: { message: unknown }) => void;
  'chat:runtime-event': (data: unknown) => void;
  'gateway:ready': () => void;
  'gateway:health': (payload: unknown) => void;
  'gateway:presence': (payload: unknown) => void;
}

/**
 * Gateway Manager
 * Handles starting, stopping, and communicating with the OpenClaw Gateway
 */
export class GatewayManager extends EventEmitter {
  private process: Electron.UtilityProcess | null = null;
  private processExitCode: number | null = null; // set by exit event, replaces exitCode/signalCode
  private ownsProcess = false;
  private ws: WebSocket | null = null;
  private status: GatewayStatus = {
    state: 'stopped',
    port: PORTS.OPENCLAW_GATEWAY,
  };
  private readonly stateController: GatewayStateController;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectAttempts = 0;
  private reconnectConfig: ReconnectConfig;
  private shouldReconnect = true;
  private startLock = false;
  private lastSpawnSummary: string | null = null;
  private recentStartupStderrLines: string[] = [];
  private startupTrace = new GatewayStartupTraceCollector();
  private pendingRequests: Map<string, PendingGatewayRequest> = new Map();
  private deviceIdentity: DeviceIdentity | null = null;
  private restartInFlight: Promise<void> | null = null;
  private readonly connectionMonitor = new GatewayConnectionMonitor();
  private readonly capabilityMonitor = new GatewayCapabilityMonitor();
  private readonly lifecycleController = new GatewayLifecycleController();
  private readonly restartController = new GatewayRestartController();
  private readonly restartGovernor = new GatewayRestartGovernor();
  private readonly recoveryController: GatewayRecoveryController;
  private readonly compactionActivity: GatewayCompactionActivity;
  private deadlineEscalationTimer: NodeJS.Timeout | null = null;
  private deadlineEscalationPending = false;
  private deadlineProbeInFlight = false;
  private deferredDeadlineProbeLivenessAt: number | undefined;
  private externalShutdownSupported: boolean | null = null;
  private reconnectAttemptsTotal = 0;
  private reconnectSuccessTotal = 0;
  public static readonly RESTART_COOLDOWN_MS = 5_000;
  private static readonly PORT_PROBE_INTERVAL_MS = 30_000;
  private static readonly PORT_PROBE_TIMEOUT_MS = 5_000;
  private static readonly PORT_PROBE_MAX_FAILURES = 3;
  // info RPC 探针只做诊断记录（重启由 RecoveryController 决定）；收紧到 20s/2 次，假死窗口内提供更密集的失败时间线
  private static readonly RPC_PROBE_INTERVAL_MS = 20_000;
  private static readonly RPC_PROBE_MAX_FAILURES = 2;
  private static readonly RPC_PROBE_TIMEOUT_MS = 15_000;
  private static readonly WATCHDOG_PROBE_INTERVAL_MS = 60_000;
  private static readonly WATCHDOG_PROBE_TIMEOUT_MS = 10_000;
  private static readonly WATCHDOG_MAX_FAILURES = 3;
  private static readonly GATEWAY_READY_FALLBACK_PROBE_DELAYS_MS = [1_500, 3_000, 5_000, 8_000, 12_000, 30_000] as const;
  private lastRestartAt = 0;
  private watchdogTimer: NodeJS.Timeout | null = null;
  // info watchdog 首次探测延迟句柄，stop 时需要取消防止幽灵探测
  private watchdogStartupTimer: NodeJS.Timeout | null = null;
  private watchdogConsecutiveFailures = 0;
  private watchdogLastHealthyAt = Date.now();
  private lastAliveAt: number | null = null;
  private lastRpcSuccessAt: number | null = null;
  private lastRpcFailureAt: number | null = null;
  private lastRpcFailureMethod: string | null = null;
  private lastHeartbeatTimeoutAt: number | undefined;
  private lastSocketCloseAt: number | undefined;
  private lastSocketCloseCode: number | undefined;
  private consecutiveRpcFailures = 0;
  private lastChannelsStatusOkAt: number | undefined;
  private lastChannelsStatusFailureAt: number | undefined;
  private isAutoReconnectStart = false;
  private gatewayReadyFallbackTimer: NodeJS.Timeout | null = null;
  private gatewayReadyFallbackAttempt = 0;
  private upgradeSnapshotCleanupAttempted = false;
  // info 本次 start() 内最近一次 spawn 时间（0 表示尚未 spawn，用于识别 1012 恢复场景）
  private startSpawnedAt = 0;
  // info 最近一条已记录的 stderr 内容，用于相邻重复行去重
  private lastStderrLine = '';
  private powerListenersRegistered = false;

  constructor(config?: Partial<ReconnectConfig>) {
    super();
    // info 压缩结束后恢复被推迟的升级重启，避免打断长压缩
    this.compactionActivity = new GatewayCompactionActivity((active) => {
      if (!active) this.recoveryController.resumeDeferredEscalation();
    });
    this.recoveryController = new GatewayRecoveryController({
      isExternallyManaged: () => !this.ownsProcess,
      isCompactionActive: () => this.compactionActivity.isActive(),
      requestDeadlineProbe: async () => await this.probeRecoveryDeadline(),
      requestOwnedProcessEscalation: (reason) => this.requestOwnedProcessRecovery(reason),
      requestExternalTransportReconnect: (reason) => this.requestExternalTransportReconnect(reason),
    });
    this.stateController = new GatewayStateController({
      emitStatus: (status) => {
        this.status = status;
        this.emit('status', status);
      },
      onTransition: (previousState, nextState) => {
        if (nextState === 'running') {
          this.restartGovernor.onRunning();
        }
        this.restartController.flushDeferredRestart(
          `status:${previousState}->${nextState}`,
          {
            state: this.status.state,
            startLock: this.startLock,
            shouldReconnect: this.shouldReconnect,
          },
          () => {
            void this.restart().catch((error) => {
              logger.warn('Deferred Gateway restart failed:', error);
            });
          },
        );
      },
    });
    this.reconnectConfig = { ...DEFAULT_RECONNECT_CONFIG, ...config };
    this.on('gateway:ready', () => {
      this.resetGatewayReadyFallback();
      if (this.status.state === 'running' && !this.status.gatewayReady) {
        logger.info('Gateway subsystems ready (event received)');
        this.setStatus({ gatewayReady: true });
      }
      void this.cleanupOpenClawUpgradeSnapshot();
    });
    this.on('gateway:health', () => {
      // No-op: health is tracked by capabilityMonitor
    });
    this.on('gateway:presence', () => {
      // No-op: presence is tracked by capabilityMonitor
    });
    // Device identity is loaded lazily in start() — not in the constructor —
    // so that async file I/O and key generation don't block module loading.
    this.registerPowerMonitorListeners();
  }

  // info 注册系统电源事件监听，睡眠/唤醒时抑制探针误判触发的 Gateway 重启
  private registerPowerMonitorListeners(): void {
    if (this.powerListenersRegistered) return;
    this.powerListenersRegistered = true;

    // info powerMonitor 须在 app ready 后使用，未 ready 时延迟注册
    void app.whenReady().then(() => this.attachPowerMonitorListeners());
  }

  // info 实际挂接 powerMonitor suspend/resume 监听
  // info 探针重启已移交 RecoveryController（其 liveness deadline 天然容忍唤醒恢复），
  // 此处仅记录日志供诊断
  private attachPowerMonitorListeners(): void {
    powerMonitor.on('suspend', () => {
      logger.info('[powerMonitor] System suspending');
    });

    powerMonitor.on('resume', () => {
      logger.info('[powerMonitor] System resumed');
    });
  }

  private async initDeviceIdentity(): Promise<void> {
    if (this.deviceIdentity) return; // already loaded
    try {
      const identityPath = path.join(
        app.getPath('userData'),
        'yuanx-device-identity.json',
      );
      this.deviceIdentity = await loadOrCreateDeviceIdentity(identityPath);
      logger.debug(
        `Device identity loaded (deviceId=${this.deviceIdentity.deviceId})`,
      );
    } catch (err) {
      logger.warn(
        'Failed to load device identity, scopes will be limited:',
        err,
      );
    }
  }

  private sanitizeSpawnArgs(args: string[]): string[] {
    const sanitized = [...args];
    const tokenIdx = sanitized.indexOf('--token');
    if (tokenIdx !== -1 && tokenIdx + 1 < sanitized.length) {
      sanitized[tokenIdx + 1] = '[redacted]';
    }
    return sanitized;
  }

  private isUnsupportedShutdownError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error);
    return /unknown method:\s*shutdown/i.test(message);
  }
  /**
   * Get current Gateway status
   */
  getStatus(): GatewayStatus {
    return this.stateController.getStatus();
  }

  /**
   * 获取 Gateway 原始诊断快照
   * 不包含 capability 封装，直接返回底层诊断数据
   */
  getDiagnostics(): GatewayDiagnosticsSnapshot {
    return this.getDiagnosticsSnapshot();
  }

  /* 获取当前 Gateway 能力快照 */
  getCapabilitySnapshot(): GatewayCapabilitySnapshot {
    return this.capabilityMonitor.buildSnapshot({
      status: this.stateController.getStatus(),
      transportConnected: this.ws?.readyState === WebSocket.OPEN,
      diagnostics: this.getDiagnosticsSnapshot(),
      summary: this.getHealthSummary(),
    });
  }

  /* 获取 Gateway 重启治理观测数据 */
  getRestartObservability(): ReturnType<
    GatewayRestartGovernor['getObservability']
  > {
    return this.restartGovernor.getObservability();
  }

  /**
   * Check if Gateway is connected and ready
   */
  isConnected(): boolean {
    return this.stateController.isConnected(
      this.ws?.readyState === WebSocket.OPEN,
    );
  }

  /**
   * Get the loaded device identity (may be null if not yet initialized)
   */
  getDeviceIdentity(): DeviceIdentity | null {
    return this.deviceIdentity;
  }

  /**
   * Start Gateway process
   */
  async start(): Promise<void> {
    if (this.startLock) {
      logger.debug(
        'Gateway start ignored because a start flow is already in progress',
      );
      return;
    }

    if (this.status.state === 'running') {
      logger.debug('Gateway already running, skipping start');
      return;
    }

    this.startLock = true;
    const startEpoch = this.lifecycleController.bump('start');
    logger.info(`Gateway start requested (port=${this.status.port})`);
    this.lastSpawnSummary = null;
    this.shouldReconnect = true;
    // info 重置 spawn 时间戳，用于区分冷启动与 1012 进程内恢复场景
    this.startSpawnedAt = 0;

    // Lazily load device identity (async file I/O + key generation).
    // Must happen before connect() which uses the identity for the handshake.
    await this.initDeviceIdentity();

    // Manual start should override and cancel any pending reconnect timer.
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
      logger.debug(
        'Cleared pending reconnect timer because start was requested manually',
      );
    }

    // Only reset reconnectAttempts on manual start, not on auto-reconnect.
    if (!this.isAutoReconnectStart) {
      this.reconnectAttempts = 0;
    }
    this.isAutoReconnectStart = false; // consume the flag
    this.capabilityMonitor.reset();
    this.setStatus({
      state: 'starting',
      // info 展示真实重连计数而非恒 0，避免状态误导
      reconnectAttempts: this.reconnectAttempts,
      gatewayReady: false,
    });
    this.resetGatewayReadyFallback();

    // Check if Python environment is ready (self-healing) asynchronously.
    // Fire-and-forget: only needs to run once, not on every retry.
    warmupManagedPythonReadiness();

    try {
      /** 确保 aiKK skills 已部署（首次启动时自动生成人设文件） */
      try {
        const deployService = DeployService.getInstance();
        const deployResult = await deployService.deploy({ force: false });

        if (deployResult.success && deployResult.writtenFiles.length > 0) {
          logger.info(
            `[aiKK] 首次部署成功，已创建 ${deployResult.writtenFiles.length} 个文件`,
          );
        } else if (!deployResult.success) {
          logger.warn(`[aiKK] 部署警告: ${deployResult.error || '未知错误'}`);
        }
      } catch (deployError) {
        /** 部署失败不阻塞 Gateway 启动，仅记录警告 */
        logger.warn(
          `[aiKK] 部署异常: ${deployError instanceof Error ? deployError.message : String(deployError)}`,
        );
      }

      await runGatewayStartupSequence({
        port: this.status.port,
        hasOwnedProcess: () => this.process != null && this.ownsProcess,
        shouldWaitForPortFree: process.platform === 'win32',
        resetStartupStderrLines: () => {
          this.recentStartupStderrLines = [];
        },
        getStartupStderrLines: () => this.recentStartupStderrLines,
        assertLifecycle: (phase) => {
          this.lifecycleController.assert(startEpoch, phase);
        },
        findExistingGateway: async (port) => {
          // info 动态读取当前进程 pid，重试迭代中刚 spawn 的 Gateway 不会被误判为孤儿杀掉
          return await findExistingGatewayProcess({ port, ownedPid: this.process?.pid });
        },
        connect: async (port, externalToken) => {
          await this.connect(port, externalToken);
        },
        onConnectedToExistingGateway: () => {
          // If the existing gateway is actually our own spawned UtilityProcess
          // (e.g. after a self-restart code=1012), keep ownership so that
          // stop() can still terminate the process during a restart() cycle.
          const isOwnProcess = this.process?.pid != null && this.ownsProcess;
          if (isOwnProcess) {
            // info 1012 自恢复成功等价于完成一次重启，记录时间供 deferred-restart 丢弃过期请求
            this.restartController.recordRestartCompleted();
          }
          if (!isOwnProcess) {
            this.ownsProcess = false;
            this.setStatus({ pid: undefined });
          }

          this.startHealthCheck();
        },
        waitForPortFree: async (port) => {
          // info 启动路径超时抛错，端口被占时受控重试而非 spawn 后 EADDRINUSE 崩溃
          await waitForPortFree(port, 30000, { throwOnTimeout: true });
        },
        startProcess: async () => {
          await this.startProcess();
          this.startSpawnedAt = Date.now();
        },
        /** 等待 Gateway 进程就绪，独立于 connect 步骤 */
        waitForReady: async (port) => {
          // info 1012 进程内重启通常数秒内恢复：自有进程存活时不占用冷启动 2400 次预算
          const recoveringOwnedProcess =
            this.startSpawnedAt === 0 && this.process?.pid != null && this.ownsProcess;
          await waitForGatewayReady({
            port,
            getProcessExitCode: () => this.processExitCode,
            ...(recoveringOwnedProcess ? { retries: 50 } : {}),
          });
        },
        // info 1012 恢复失败时终止僵死自有进程（进程存活但不再服务 WS）
        terminateStaleOwnedProcess: async () => {
          const shouldReconnect = this.shouldReconnect;
          this.shouldReconnect = false;
          try {
            await this.forceTerminateOwnedProcessForQuit();
          } finally {
            this.shouldReconnect = shouldReconnect;
          }
        },
        onConnectedToManagedGateway: () => {
          this.startHealthCheck();
          logger.debug('Gateway started successfully');
        },
        runDoctorRepair: async () => await runOpenClawDoctorRepair(),
        onDoctorRepairSuccess: () => {
          this.setStatus({
            state: 'starting',
            error: undefined,
            reconnectAttempts: 0,
          });
        },
        delay: async (ms) => {
          await new Promise((resolve) => setTimeout(resolve, ms));
        },
      });
    } catch (error) {
      if (error instanceof LifecycleSupersededError) {
        logger.debug(error.message);
        return;
      }
      logger.error(
        `Gateway start failed (port=${this.status.port}, reconnectAttempts=${this.reconnectAttempts}, spawn=${this.lastSpawnSummary ?? 'n/a'})`,
        error,
      );
      this.setStatus({ state: 'error', error: String(error) });
      const fatalStartupFailure = isOpenClawFatalConfigExitCode(this.processExitCode)
        || hasFatalRuntimeFailureSignal(error, this.recentStartupStderrLines)
        || hasStartupMigrationLockSignal(error, this.recentStartupStderrLines)
        || hasInvalidConfigFailureSignal(error, this.recentStartupStderrLines);
      if (fatalStartupFailure) {
        this.shouldReconnect = false;
        logger.error('Gateway startup failed fatally; automatic reconnect disabled');
      } else if (this.shouldReconnect) {
        logger.warn('Gateway start failed; scheduling auto-reconnect recovery');
        this.scheduleReconnect();
      }
      throw error;
    } finally {
      this.startLock = false;
      this.restartController.flushDeferredRestart(
        'start:finally',
        {
          state: this.status.state,
          startLock: this.startLock,
          shouldReconnect: this.shouldReconnect,
        },
        () => {
          void this.restart().catch((error) => {
            logger.warn('Deferred Gateway restart failed:', error);
          });
        },
      );
    }
  }

  /**
   * Stop Gateway process
   */
  async stop(): Promise<void> {
    logger.info('Gateway stop requested');
    // info 停止设备配对自动审批监听
    cancelControlUiDeviceAutoApproval();
    this.lifecycleController.bump('stop');
    // Disable auto-reconnect
    this.shouldReconnect = false;

    // Clear all timers
    this.clearAllTimers();

    // info 取消恢复状态机升级定时器
    this.clearDeadlineEscalation();

    // If this manager is attached to an external gateway process, ask it to shut down
    // over protocol before closing the socket.
    if (
      !this.ownsProcess &&
      this.ws?.readyState === WebSocket.OPEN &&
      this.externalShutdownSupported !== false
    ) {
      try {
        await this.rpc('shutdown', undefined, 5000);
        this.externalShutdownSupported = true;
      } catch (error) {
        if (this.isUnsupportedShutdownError(error)) {
          this.externalShutdownSupported = false;
          logger.info(
            'External Gateway does not support "shutdown"; skipping shutdown RPC for future stops',
          );
        } else {
          logger.warn(
            'Failed to request shutdown for externally managed Gateway:',
            error,
          );
        }
      }
    }

    // info 自有进程同样先请求协议级优雅退出：deadline 恢复重启时，gateway 若仍有响应
    // （假死前在途的流式生成），shutdown RPC 允许其排空在途会话后自行退出；
    // 真死（事件环冻结/进程挂起）则 RPC 超时，落入下方强杀路径，总停机时长不变。
    // 外部分支（!ownsProcess）语义不同：外部进程由外部管理器负责强杀，这里只通知。
    if (
      this.ownsProcess &&
      this.ws?.readyState === WebSocket.OPEN
    ) {
      try {
        await this.rpc('shutdown', undefined, 2000);
        logger.info('Owned Gateway acknowledged shutdown RPC; waiting for graceful exit');
      } catch {
        // info 假死/超时：静默走强杀，不打日志噪声（与外部分支的 unsupported 学习语义不同）
      }
    }

    // Close WebSocket
    if (this.ws) {
      try {
        this.ws.terminate();
      } catch {
        /* ignore */
      }
      this.ws = null;
    }

    // Kill process
    if (this.process && this.ownsProcess) {
      const child = this.process;
      await terminateOwnedGatewayProcess(child);

      if (this.process === child) {
        this.process = null;
      }
    }
    this.ownsProcess = false;

    clearPendingGatewayRequests(
      this.pendingRequests,
      new Error('Gateway stopped'),
    );

    this.restartController.resetDeferredRestart();
    this.isAutoReconnectStart = false;
    this.capabilityMonitor.reset();
    this.consecutiveRpcFailures = 0;
    this.setStatus({
      state: 'stopped',
      error: undefined,
      pid: undefined,
      connectedAt: undefined,
      uptime: undefined,
      gatewayReady: false,
    });

    // 停止审批管理器，释放资源
    const approvalManager = getApprovalManager();
    approvalManager.stop();

    // info 停止恢复状态机与压缩跟踪
    this.cancelDeadlineRecovery();
    this.compactionActivity.reset();

    this.stopWatchdog();
  }

  /**
   * Best-effort emergency cleanup for app-quit timeout paths.
   * Only terminates a process this manager still owns.
   */
  async forceTerminateOwnedProcessForQuit(): Promise<boolean> {
    this.stopWatchdog();

    if (!this.process || !this.ownsProcess) {
      return false;
    }

    const child = this.process;
    await terminateOwnedGatewayProcess(child);
    if (this.process === child) {
      this.process = null;
    }
    this.ownsProcess = false;
    this.setStatus({ pid: undefined });
    return true;
  }

  /**
   * Restart Gateway process
   */
  async restart(): Promise<void> {
    if (
      this.restartController.isRestartDeferred({
        state: this.status.state,
        startLock: this.startLock,
      })
    ) {
      this.restartController.markDeferredRestart('restart', {
        state: this.status.state,
        startLock: this.startLock,
      });
      return;
    }

    if (this.restartInFlight) {
      logger.debug(
        'Gateway restart already in progress, joining existing request',
      );
      await this.restartInFlight;
      return;
    }

    const decision = this.restartGovernor.decide();
    if (!decision.allow) {
      const observability = this.restartGovernor.getObservability();
      logger.warn(
        `[gateway-restart-governor] restart suppressed reason=${decision.reason} retryAfterMs=${decision.retryAfterMs} ` +
          `suppressed=${observability.suppressed_total} executed=${observability.executed_total} circuitOpenUntil=${observability.circuit_open_until}`,
      );
      const props = {
        reason: decision.reason,
        retry_after_ms: decision.retryAfterMs,
        gateway_restart_suppressed_total: observability.suppressed_total,
        gateway_restart_executed_total: observability.executed_total,
        gateway_restart_circuit_open_until: observability.circuit_open_until,
      };
      logger.info('[gateway-refresh] restart suppressed', props);
      return;
    }

    const pidBefore = this.status.pid;
    logger.info(
      `[gateway-refresh] mode=restart requested pidBefore=${pidBefore ?? 'n/a'}`,
    );
    this.restartInFlight = (async () => {
      await this.stop();
      await this.start();
    })();

    try {
      await this.restartInFlight;
      this.restartGovernor.recordExecuted();
      // info 记录重启完成时间，供 deferred-restart 丢弃过期请求
      this.restartController.recordRestartCompleted();
      const observability = this.restartGovernor.getObservability();
      logger.info(
        `[gateway-refresh] mode=restart result=applied pidBefore=${pidBefore ?? 'n/a'} pidAfter=${this.status.pid ?? 'n/a'} ` +
          `suppressed=${observability.suppressed_total} executed=${observability.executed_total} circuitOpenUntil=${observability.circuit_open_until}`,
      );
    } catch (error) {
      // info restart 中 start 失败时恢复自愈能力：stop() 已置 shouldReconnect=false，
      // 不恢复会导致 Gateway 永久停留在 error 态不再自动恢复
      logger.error('Gateway restart failed, restoring auto-reconnect recovery:', error);
      this.shouldReconnect = true;
      this.scheduleReconnect();
      throw error;
    } finally {
      this.restartInFlight = null;
      this.restartController.flushDeferredRestart(
        'restart:finally',
        {
          state: this.status.state,
          startLock: this.startLock,
          shouldReconnect: this.shouldReconnect,
        },
        () => {
          void this.restart().catch((error) => {
            logger.warn('Deferred Gateway restart failed:', error);
          });
        },
      );
    }
  }

  /**
   * Debounced restart — coalesces multiple rapid restart requests into a
   * single restart after `delayMs` of inactivity.  This prevents the
   * cascading stop/start cycles that occur when provider:save,
   * provider:setDefault and channel:saveConfig all fire within seconds
   * of each other during setup.
   */
  debouncedRestart(delayMs = 2000): void {
    this.restartController.debouncedRestart(delayMs, () => {
      void this.restart().catch((err) => {
        logger.warn('Debounced Gateway restart failed:', err);
      });
    });
  }

  /**
   * Clear all active timers
   */
  private clearAllTimers(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.connectionMonitor.clear();
    this.restartController.clearDebounceTimer();
    this.resetGatewayReadyFallback();
  }

  private clearGatewayReadyFallbackTimer(): void {
    if (this.gatewayReadyFallbackTimer) {
      clearTimeout(this.gatewayReadyFallbackTimer);
      this.gatewayReadyFallbackTimer = null;
    }
  }

  private resetGatewayReadyFallback(): void {
    this.clearGatewayReadyFallbackTimer();
    this.gatewayReadyFallbackAttempt = 0;
  }

  private getNextGatewayReadyFallbackDelayMs(): number {
    const delays = GatewayManager.GATEWAY_READY_FALLBACK_PROBE_DELAYS_MS;
    const index = Math.min(this.gatewayReadyFallbackAttempt, delays.length - 1);
    const delayMs = delays[index]!;
    this.gatewayReadyFallbackAttempt += 1;
    return delayMs;
  }

  private scheduleGatewayReadyFallback(delayMs?: number): void {
    if (this.status.state !== 'running' || this.status.gatewayReady) {
      return;
    }
    this.clearGatewayReadyFallbackTimer();
    const effectiveDelayMs = delayMs ?? this.getNextGatewayReadyFallbackDelayMs();
    this.gatewayReadyFallbackTimer = setTimeout(() => {
      this.gatewayReadyFallbackTimer = null;
      void this.probeGatewayReadyFallback();
    }, effectiveDelayMs);
  }

  private async probeGatewayReadyFallback(): Promise<void> {
    if (this.status.state !== 'running' || this.status.gatewayReady) {
      return;
    }

    logger.info('Gateway ready fallback triggered; probing RPC router before marking ready');
    const startedAt = Date.now();
    try {
      await this.rpc('system-presence', {}, 5_000);
      this.capabilityMonitor.recordCoreProbe({
        ok: true,
        checkedAt: Date.now(),
        durationMs: Date.now() - startedAt,
      });
      if (this.status.state === 'running' && !this.status.gatewayReady) {
        logger.info('Gateway ready fallback RPC router probe succeeded');
        this.resetGatewayReadyFallback();
        this.setStatus({ gatewayReady: true });
      }
    } catch (error) {
      this.capabilityMonitor.recordCoreProbe({
        ok: false,
        checkedAt: Date.now(),
        durationMs: Date.now() - startedAt,
        error: error instanceof Error ? error.message : String(error),
      });
      logger.warn('Gateway ready fallback RPC router probe failed; waiting for gateway.ready event or heartbeat recovery:', error);
      if (this.status.state === 'running' && !this.status.gatewayReady) {
        this.scheduleGatewayReadyFallback();
      }
    }
  }

  private async cleanupOpenClawUpgradeSnapshot(): Promise<void> {
    if (this.upgradeSnapshotCleanupAttempted) return;
    this.upgradeSnapshotCleanupAttempted = true;
    // No-op: yuan-platform doesn't have upgrade snapshots, but the flag prevents re-attempts
    logger.debug('Upgrade snapshot cleanup gateway.ready handler triggered');
  }

  /**
   * Make an RPC call to the Gateway
   * Uses OpenClaw protocol format: { type: "req", id: "...", method: "...", params: {...} }
   */
  async rpc<T>(
    method: string,
    params?: unknown,
    timeoutMs = 30000,
  ): Promise<T> {
    const startedAt = Date.now();
    return new Promise<T>((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error('Gateway not connected'));
        return;
      }

      const id = crypto.randomUUID();

      // Set timeout for request
      const timeout = setTimeout(() => {
        rejectPendingGatewayRequest(this.pendingRequests, id, new Error(`RPC timeout: ${method}`));
      }, timeoutMs);

      // Store pending request
      this.pendingRequests.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        timeout,
        method,
        startedAt,
      });

      // Send request using OpenClaw protocol format
      const request = {
        type: 'req',
        id,
        method,
        params,
      };

      try {
        this.ws.send(JSON.stringify(request));
      } catch (error) {
        rejectPendingGatewayRequest(this.pendingRequests, id, new Error(`Failed to send RPC request: ${error}`));
      }
    }).then((result) => {
      this.recordRpcSuccess();
      if (isCoreRpcMethod(method)) {
        this.capabilityMonitor.recordCoreProbe({
          ok: true,
          checkedAt: Date.now(),
          durationMs: Date.now() - startedAt,
        });
      }
      const capability = classifyCapabilityMethod(method);
      if (capability) {
        this.capabilityMonitor.recordCapabilitySuccess(
          capability,
          result,
          Date.now() - startedAt,
        );
      }
      return result as T;
    }).catch((error) => {
      const capability = classifyCapabilityMethod(method);
      if (capability) {
        this.capabilityMonitor.recordCapabilityFailure(capability, error, Date.now() - startedAt);
      }
      if (isTransportRpcFailure(method, error)) {
        this.capabilityMonitor.recordCoreProbe({
          ok: false,
          checkedAt: Date.now(),
          durationMs: Date.now() - startedAt,
          error: error instanceof Error ? error.message : String(error),
        });
        this.recordRpcFailure(method);
      }
      throw error;
    });
  }

  /**
   * Start health check monitoring
   */
  private startHealthCheck(): void {
    this.connectionMonitor.startHealthCheck({
      shouldCheck: () => this.status.state === 'running',
      checkHealth: () => this.checkTransportHealth(),
      onUnhealthy: (errorMessage) => {
        this.emit('error', new Error(errorMessage));
      },
      onError: () => {},
    });

    this.startWatchdog();
  }

  /**
   * 启动主进程内 watchdog 探测定时器
   * 使用 setInterval 在主进程中定期探测 Gateway 健康状态
   * 替代原来的 utilityProcess.fork 方案，避免子进程兼容性问题
   */
  private startWatchdog(): void {
    if (this.watchdogTimer) {
      logger.debug('Gateway watchdog already running');
      return;
    }

    // info 首次探测延迟 30 秒，避免与 Gateway 初始化竞争
    const initialDelay = 30_000;
    // info 保存延迟句柄：stop() 发生在延迟窗口内时必须取消，否则幽灵 watchdog 会在 stopped 态持续探测
    this.watchdogStartupTimer = setTimeout(() => {
      this.watchdogStartupTimer = null;
      void this.runWatchdogProbe();
      this.watchdogTimer = setInterval(
        () => void this.runWatchdogProbe(),
        GatewayManager.WATCHDOG_PROBE_INTERVAL_MS,
      );
    }, initialDelay);

    logger.info('Gateway watchdog started (in-process mode)');
  }

  /**
   * 停止 watchdog 探测定时器
   */
  private stopWatchdog(): void {
    // info 清除启动延迟句柄，防止 stop 后 watchdog 仍被拉起
    if (this.watchdogStartupTimer) {
      clearTimeout(this.watchdogStartupTimer);
      this.watchdogStartupTimer = null;
    }

    if (this.watchdogTimer) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    // info 重置失败计数，避免下次启动继承旧计数立即触发重启
    this.watchdogConsecutiveFailures = 0;
  }

  /**
   * 执行单次 watchdog 探测
   * 通过 TCP 端口检测和 WebSocket 握手检测判断 Gateway 健康状态
   */
  private async runWatchdogProbe(): Promise<void> {
    try {
      const portReachable = await this.watchdogProbePort();
      if (!portReachable) {
        this.handleWatchdogProbeFailed('port unreachable');
        return;
      }

      const wsOk = await this.watchdogProbeWebSocket();
      if (!wsOk) {
        this.handleWatchdogProbeFailed('ws handshake failed');
        return;
      }

      // info 探测成功
      if (this.watchdogConsecutiveFailures > 0) {
        logger.info(
          `[gateway-watchdog] Gateway recovered after ${this.watchdogConsecutiveFailures} failures`,
        );
      }
      this.watchdogConsecutiveFailures = 0;
      this.watchdogLastHealthyAt = Date.now();
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      this.handleWatchdogProbeFailed(`probe exception: ${errorMsg}`);
    }
  }

  /**
   * 处理 watchdog 探测失败
   * 连续失败次数达到阈值时触发 Gateway 重启
   */
  private handleWatchdogProbeFailed(error: string): void {
    this.watchdogConsecutiveFailures += 1;
    logger.warn(
      `[gateway-watchdog] Probe failed: ${error} ` +
        `(${this.watchdogConsecutiveFailures}/${GatewayManager.WATCHDOG_MAX_FAILURES})`,
    );

    if (
      this.watchdogConsecutiveFailures >= GatewayManager.WATCHDOG_MAX_FAILURES
    ) {
      // info watchdog 仅做诊断记录，不直接重启；重启统一由 RecoveryController 升级
      logger.error(
        `[gateway-watchdog] Gateway unhealthy after ${this.watchdogConsecutiveFailures} consecutive failures (${error})`,
      );
    }
  }

  /**
   * TCP 端口探测 — 检测 Gateway 端口是否可达
   */
  private watchdogProbePort(): Promise<boolean> {
    return new Promise((resolve) => {
      const socket = new net.Socket();
      const timer = setTimeout(() => {
        socket.destroy();
        resolve(false);
      }, GatewayManager.WATCHDOG_PROBE_TIMEOUT_MS);

      socket.connect(this.status.port, '127.0.0.1', () => {
        clearTimeout(timer);
        socket.destroy();
        resolve(true);
      });

      socket.on('error', () => {
        clearTimeout(timer);
        socket.destroy();
        resolve(false);
      });
    });
  }

  /**
   * WebSocket 探测 — 检测 Gateway 是否能正常处理 WS 握手
   * 使用 terminate() 关闭连接，避免 Windows TIME_WAIT 累积
   */
  private watchdogProbeWebSocket(): Promise<boolean> {
    return new Promise((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${this.status.port}/ws`);
      let settled = false;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            ws.terminate();
          } catch {
            /* ignore */
          }
          resolve(false);
        }
      }, GatewayManager.WATCHDOG_PROBE_TIMEOUT_MS);

      ws.on('open', () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          try {
            ws.terminate();
          } catch {
            /* ignore */
          }
          resolve(true);
        }
      });

      ws.on('message', (data: WebSocket.Data) => {
        try {
          const msg = JSON.parse(data.toString()) as {
            type?: string;
            event?: string;
          };
          if (msg.type === 'event' && msg.event === 'connect.challenge') {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              try {
                ws.terminate();
              } catch {
                /* ignore */
              }
              resolve(true);
            }
          }
        } catch {
          // ignore parse errors
        }
      });

      ws.on('error', () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(false);
        }
      });

      ws.on('close', () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(false);
        }
      });
    });
  }

  /**
   * Check Gateway transport health via WebSocket ping
   * OpenClaw Gateway doesn't have an HTTP /health endpoint
   */
  private async checkTransportHealth(): Promise<{
    ok: boolean;
    error?: string;
    uptime?: number;
  }> {
    try {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        const uptime = this.status.connectedAt
          ? Math.floor((Date.now() - this.status.connectedAt) / 1000)
          : undefined;
        return { ok: true, uptime };
      }
      return { ok: false, error: 'WebSocket not connected' };
    } catch (error) {
      return { ok: false, error: String(error) };
    }
  }

  async checkHealth(options?: { probe?: boolean }): Promise<GatewayHealthReport> {
    const transport = await this.checkTransportHealth();
    if (transport.ok && this.status.state === 'running' && this.status.gatewayReady !== false) {
      const timeoutMs = options?.probe ? 8_000 : 3_000;
      const [healthResult, statusResult] = await Promise.allSettled([
        this.rpc('health', { probe: options?.probe === true }, timeoutMs),
        this.rpc('status', {}, timeoutMs),
      ]);

      if (healthResult.status === 'fulfilled') {
        this.capabilityMonitor.recordOpenClawHealth(healthResult.value as unknown);
      }
      if (statusResult.status === 'fulfilled') {
        this.capabilityMonitor.recordOpenClawStatus(statusResult.value as unknown);
      }
    }

    return {
      ...transport,
      capabilities: this.getCapabilitySnapshot(),
    };
  }

  /**
   * Start Gateway process
   * Uses OpenClaw npm package from node_modules (dev) or resources (production)
   */
  private async startProcess(): Promise<void> {
    // openclaw 引擎不支持 Electron node，必须等 mise node 就绪后再启动 Gateway
    await ensureMiseNodeReady();
    if (!existsSync(getMiseNodeExecutablePath())) {
      throw new Error(
        'mise node 未就绪，无法启动 OpenClaw Gateway（请检查网络或镜像配置后重试）',
      );
    }
    const launchContext = await prepareGatewayLaunchContext(this.status.port);
    await unloadLaunchctlGatewayService();
    this.processExitCode = null;

    this.startupTrace.reset();
    const launchStart = Date.now();

    const { child, lastSpawnSummary } = await launchGatewayProcess({
      port: this.status.port,
      launchContext,
      sanitizeSpawnArgs: (args) => this.sanitizeSpawnArgs(args),
      getCurrentState: () => this.status.state,
      getShouldReconnect: () => this.shouldReconnect,
      onStderrLine: (line) => {
        // info 记录压缩生命周期诊断，压缩期间推迟探针升级重启
        this.compactionActivity.recordStderrLine(line);
        recordGatewayStartupStderrLine(this.recentStartupStderrLines, line);
        const classified = classifyGatewayStderrMessage(line);
        if (classified.level === 'drop') return;
        // info 相邻重复行去重，避免 Gateway 报错刷屏产生日志洪水
        if (classified.normalized === this.lastStderrLine) return;
        this.lastStderrLine = classified.normalized;
        if (classified.level === 'debug') {
          logger.debug(`[Gateway stderr] ${classified.normalized}`);
          return;
        }
        logger.warn(`[Gateway stderr] ${classified.normalized}`);
      },
      onSpawn: (pid) => {
        this.setStatus({ pid });
      },
      onExit: (exitedChild, code) => {
        this.processExitCode = code;
        this.ownsProcess = false;
        this.connectionMonitor.clear();
        this.compactionActivity.reset();
        this.cancelDeadlineRecovery();
        this.capabilityMonitor.reset();
        if (this.process === exitedChild) {
          this.process = null;
        }
        this.emit('exit', code);

        if (this.status.state === 'running') {
          this.setStatus({ state: 'stopped' });
        }

        const orchestratedStartupFailure = isOpenClawFatalConfigExitCode(code)
          || hasFatalRuntimeFailureSignal(undefined, this.recentStartupStderrLines)
          || hasStartupMigrationLockSignal(undefined, this.recentStartupStderrLines)
          || hasInvalidConfigFailureSignal(undefined, this.recentStartupStderrLines);
        if (orchestratedStartupFailure) {
          if (this.status.state !== 'starting') this.shouldReconnect = false;
          logger.error(`Gateway process reported a non-retriable startup condition (code=${String(code)}); reconnect not scheduled`);
          return;
        }

        this.scheduleReconnect();
      },
      onError: () => {
        this.ownsProcess = false;
        if (this.process === child) {
          this.process = null;
        }
      },
    });

    this.startupTrace.recordStage('process-launch', Date.now() - launchStart);
    const launchDurationMs = Date.now() - launchStart;
    /* 慢阶段诊断：超过 10s 发出诊断日志 */
    if (launchDurationMs > 10_000) {
      logger.warn(
        `[Gateway 启动诊断] process-launch 阶段耗时 ${launchDurationMs}ms，超过 10s 阈值`,
      );
    }

    this.process = child;
    this.ownsProcess = true;
    logger.debug(
      `Gateway manager now owns process pid=${child.pid ?? 'unknown'}`,
    );
    this.lastSpawnSummary = lastSpawnSummary;
  }

  /**
   * Connect WebSocket to Gateway
   */
  private async connect(port: number, _externalToken?: string): Promise<void> {
    this.ws = await connectGatewaySocket({
      port,
      deviceIdentity: this.deviceIdentity,
      platform: process.platform,
      deviceFamily: 'desktop',
      pendingRequests: this.pendingRequests,
      /** 传入进程退出码检测，避免 Gateway 进程已退出时仍无效重试 */
      getProcessExitCode: () => this.processExitCode,
      /** info 内层重试前校验生命周期：stop() 置为 stopped 后 stale 连接流程立即中止 */
      shouldAbortRetry: () => this.status.state === 'stopped',
      /**
       * waitForGatewayReady 已经确认 Gateway 在监听，跳过连接前的额外探测
       * 避免探测超时增加不必要的延迟
       */
      skipProbe: true,
      /**
       * Gateway 服务端自身有 60s 握手超时，会在初始化未完成时主动关闭连接
       * 客户端设为 65s（略大于服务端 60s），确保由服务端关闭触发重试
       * 第二次重试时 Gateway 已完成 pricing bootstrap，通常 1s 内成功
       */
      connectTimeoutMs: 65_000,
      getToken: async () =>
        await import('../../nodeServer/store/ai/openclawControl').then(
          ({ OpenClawControlModel }) =>
            OpenClawControlModel.getSetting('gatewayToken'),
        ),
      onHandshakeComplete: (ws) => {
        this.ws = ws;
        ws.on('pong', () => {
          this.connectionMonitor.markAlive('pong');
          this.recordGatewayAlive();
        });
        this.recordGatewayAlive();
        this.lastAliveAt = Date.now();
        this.consecutiveRpcFailures = 0;
        this.setStatus({
          state: 'running',
          port,
          connectedAt: Date.now(),
          gatewayReady: false,
        });

        // 将 Gateway RPC 注入审批管理器
        const approvalManager = getApprovalManager();
        approvalManager.setGatewayRpc((method, params) =>
          this.rpc(method, params),
        );
        this.startPing();
        this.scheduleGatewayReadyFallback();
        this.startPortProbe();
        this.startRpcProbe();
        // info 连接期间持续监听并自动审批 Control UI 浏览器配对请求
        scheduleControlUiDeviceAutoApproval(this);
        void this.rpc('health', undefined, GatewayManager.RPC_PROBE_TIMEOUT_MS)
          .then((payload) => {
            this.capabilityMonitor.recordCapabilitySuccess(
              'openclawHealth',
              payload,
            );
            this.capabilityMonitor.recordOpenClawHealth(payload);
            this.setStatus({ gatewayReady: true });
            /* 慢启动诊断：总启动时间超过 30s 发出摘要 */
            const summary = this.startupTrace.getSummary();
            if (summary.totalMs > 30_000) {
              logger.warn(
                `[Gateway 启动诊断] 启动耗时 ${summary.totalMs}ms（阶段数: ${summary.stageCount}，最后阶段: ${summary.lastStage}，最慢阶段: ${summary.slowestStage ? `${summary.slowestStage.name}(${summary.slowestStage.durationMs}ms)` : '无'}），超过 30s 阈值`,
              );
            }
          })
          .catch((error) => {
            this.capabilityMonitor.recordCapabilityFailure(
              'openclawHealth',
              error,
            );
            this.setStatus({ gatewayReady: false });
          });
      },
      onMessage: (message) => {
        this.handleMessage(message);
      },
      onCloseAfterHandshake: (code) => {
        this.connectionMonitor.clear();
        // info WS 关闭时同步停止 watchdog，避免 stopped 态探测触发多余重启
        this.stopWatchdog();
        this.cancelDeadlineRecovery();
        // info 连接断开时停止设备配对自动审批监听
        cancelControlUiDeviceAutoApproval();
        this.lastSocketCloseAt = Date.now();
        this.lastSocketCloseCode = code;
        this.capabilityMonitor.reset();
        // info 1012 = Gateway 进程内重启，在途 RPC 不可能收到响应，立即拒绝避免批量 30s 超时卡顿
        if (code === 1012) {
          for (const id of [...this.pendingRequests.keys()]) {
            rejectPendingGatewayRequest(
              this.pendingRequests,
              id,
              new Error('Gateway service restart'),
            );
          }
        }
        if (this.status.state === 'running') {
          this.setStatus({ state: 'stopped' });
          // 在 Windows 上，跳过 WS 关闭触发的重连。Gateway 是本地子进程，
          // 实际崩溃已由进程退出处理器（onExit）捕获并调用 scheduleReconnect()。
          // 从 WS 关闭同时触发重连会与进程退出处理器竞争，导致重复的 start() 尝试或端口冲突。
          // 例外：code=1012 表示 Gateway 正在进行进程内重启（如配置重载），
          // UtilityProcess 保持存活，onExit 不会触发，因此必须从 WS 关闭路径重连。
          if (process.platform !== 'win32' || code === 1012) {
            this.scheduleReconnect();
          }
        }
      },
    });
  }

  /**
   * Handle incoming WebSocket message
   */
  private handleMessage(message: unknown): void {
    this.connectionMonitor.markAlive('message');
    // info 任意入站 WS 消息（含事件推送）作为控制面存活证据喂给恢复状态机
    this.recordGatewayAlive();
    // info consecutiveRpcFailures 仅在真实 RPC 成功（recordRpcSuccess）时清零，
    // 任意 WS 消息（含 tick）不应清零，否则 RPC 故障诊断字段失真

    if (typeof message !== 'object' || message === null) {
      logger.debug('Received non-object Gateway message');
      return;
    }

    const msg = message as Record<string, unknown>;

    // Handle OpenClaw protocol response format: { type: "res", id: "...", ok: true/false, ... }
    if (msg.type === 'res' && typeof msg.id === 'string') {
      if (msg.ok === false || msg.error) {
        const errorObj = msg.error as
          { message?: string; code?: number } | undefined;
        const errorMsg =
          errorObj?.message || JSON.stringify(msg.error) || 'Unknown error';
        rejectPendingGatewayRequest(
          this.pendingRequests,
          msg.id,
          new Error(errorMsg),
        );
        return;
      } else {
        resolvePendingGatewayRequest(
          this.pendingRequests,
          msg.id,
          msg.payload ?? msg,
        );
        return;
      }
    }

    // Handle OpenClaw protocol event format: { type: "event", event: "...", payload: {...} }
    if (msg.type === 'event' && typeof msg.event === 'string') {
      dispatchProtocolEvent(this, msg.event, msg.payload);
      return;
    }

    // Fallback: Check if this is a JSON-RPC 2.0 response (legacy support)
    if (
      isResponse(message) &&
      message.id &&
      this.pendingRequests.has(String(message.id))
    ) {
      if (message.error) {
        const errorMsg =
          typeof message.error === 'object'
            ? (message.error as { message?: string }).message ||
              JSON.stringify(message.error)
            : String(message.error);
        const request = rejectPendingGatewayRequest(
          this.pendingRequests,
          String(message.id),
          new Error(errorMsg),
        );
        if (request) {
          this.recordRpcFailure(request, new Error(errorMsg));
        }
      } else {
        const request = resolvePendingGatewayRequest(
          this.pendingRequests,
          String(message.id),
          message.result,
        );
        if (request) {
          this.recordRpcSuccess(request, message.result);
        }
      }
      return;
    }

    // Check if this is a JSON-RPC notification (server-initiated event)
    if (isNotification(message)) {
      dispatchJsonRpcNotification(this, message);
      return;
    }

    this.emit('message', message);
  }

  /**
   * Start ping interval to keep connection alive
   * info heartbeat miss 只记录诊断，不直接重启；重启统一由
   * RecoveryController 在 90s liveness deadline 后经验证探针升级
   */
  private startPing(): void {
    this.recoveryController.start();
    this.connectionMonitor.startPing({
      intervalMs: GATEWAY_HEARTBEAT_INTERVAL_MS,
      timeoutMs: GATEWAY_HEARTBEAT_TIMEOUT_MS,
      maxConsecutiveMisses: GATEWAY_HEARTBEAT_MAX_MISSES,
      sendPing: () => {
        if (this.ws?.readyState === WebSocket.OPEN) {
          this.ws.ping();
        }
      },
      onHeartbeatTimeout: ({ consecutiveMisses, timeoutMs }) => {
        this.lastHeartbeatTimeoutAt = Date.now();
        const pid = this.process?.pid ?? 'unknown';
        logger.warn(
          `Gateway heartbeat: ${consecutiveMisses} consecutive pong misses ` +
            `(timeout=${timeoutMs}ms, pid=${pid}, state=${this.status.state}, autoReconnect=${this.shouldReconnect}).`,
        );
      },
    });
  }

  private startPortProbe(): void {
    this.connectionMonitor.startPortProbe({
      host: '127.0.0.1',
      port: this.status.port,
      intervalMs: GatewayManager.PORT_PROBE_INTERVAL_MS,
      timeoutMs: GatewayManager.PORT_PROBE_TIMEOUT_MS,
      maxConsecutiveFailures: GatewayManager.PORT_PROBE_MAX_FAILURES,
      onPortFailure: ({ consecutiveFailures, port }) => {
        logger.warn(
          `Gateway port probe: ${consecutiveFailures} consecutive failures on port ${port}. ` +
            `Gateway may be unresponsive (diagnostic only; recovery owned by deadline controller).`,
        );
      },
      onPortRecovered: () => {
        logger.info('Gateway port probe recovered');
      },
    });
  }

  private startRpcProbe(): void {
    this.connectionMonitor.startRpcProbe({
      sendRpc: async () => {
        try {
          // info WS 未连接时跳过而非计失败，断连恢复由专门的重连机制负责
          if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
            return { ok: false, skipped: true, error: 'WebSocket not connected' };
          }
          await this.rpc(
            'health',
            undefined,
            GatewayManager.RPC_PROBE_TIMEOUT_MS,
          );
          return { ok: true };
        } catch (err) {
          const errorMsg = err instanceof Error ? err.message : String(err);
          return { ok: false, error: errorMsg };
        }
      },
      intervalMs: GatewayManager.RPC_PROBE_INTERVAL_MS,
      maxConsecutiveFailures: GatewayManager.RPC_PROBE_MAX_FAILURES,
      onRpcFailure: ({ consecutiveFailures, error }) => {
        logger.warn(
          `Gateway RPC probe: ${consecutiveFailures} consecutive failures (last: ${error ?? 'unknown'}). ` +
            `Gateway may be unresponsive (diagnostic only; recovery owned by deadline controller).`,
        );
      },
      onRpcRecovered: () => {
        logger.info('Gateway RPC probe recovered');
      },
    });
  }

  /**
   * Schedule reconnection attempt with exponential backoff
   */
  private scheduleReconnect(): void {
    const decision = getReconnectScheduleDecision({
      shouldReconnect: this.shouldReconnect,
      hasReconnectTimer: this.reconnectTimer !== null,
      reconnectAttempts: this.reconnectAttempts,
      maxAttempts: this.reconnectConfig.maxAttempts,
      baseDelay: this.reconnectConfig.baseDelay,
      maxDelay: this.reconnectConfig.maxDelay,
    });

    if (decision.action === 'skip') {
      logger.debug(`Gateway reconnect skipped (${decision.reason})`);
      return;
    }

    if (decision.action === 'already-scheduled') {
      return;
    }

    if (decision.action === 'fail') {
      logger.error(
        `Gateway reconnect failed: max attempts reached (${decision.maxAttempts})`,
      );
      this.setStatus({
        state: 'error',
        error: 'Failed to reconnect after maximum attempts',
        reconnectAttempts: this.reconnectAttempts,
      });
      return;
    }

    const cooldownRemaining = Math.max(
      0,
      GatewayManager.RESTART_COOLDOWN_MS - (Date.now() - this.lastRestartAt),
    );
    const { delay, nextAttempt, maxAttempts } = decision;
    const effectiveDelay = Math.max(delay, cooldownRemaining);
    this.reconnectAttempts = nextAttempt;
    logger.warn(
      `Scheduling Gateway reconnect attempt ${nextAttempt}/${maxAttempts} in ${effectiveDelay}ms`,
    );

    this.setStatus({
      state: 'reconnecting',
      reconnectAttempts: this.reconnectAttempts,
    });
    const scheduledEpoch = this.lifecycleController.getCurrentEpoch();

    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null;
      const skipReason = getReconnectSkipReason({
        scheduledEpoch,
        currentEpoch: this.lifecycleController.getCurrentEpoch(),
        shouldReconnect: this.shouldReconnect,
      });
      if (skipReason) {
        logger.debug(`Skipping reconnect attempt: ${skipReason}`);
        return;
      }
      const attemptNo = this.reconnectAttempts;
      this.reconnectAttemptsTotal += 1;
      try {
        // Use the guarded start() flow so reconnect attempts cannot bypass
        // lifecycle locking and accidentally start duplicate Gateway processes.
        this.isAutoReconnectStart = true;
        await this.start();
        this.reconnectSuccessTotal += 1;
        this.emitReconnectMetric('success', {
          attemptNo,
          maxAttempts,
          delayMs: effectiveDelay,
        });
        this.reconnectAttempts = 0;
      } catch (error) {
        logger.error('Gateway reconnection attempt failed:', error);
        this.emitReconnectMetric('failure', {
          attemptNo,
          maxAttempts,
          delayMs: effectiveDelay,
          error: error instanceof Error ? error.message : String(error),
        });
        this.scheduleReconnect();
      }
    }, effectiveDelay);
  }

  private emitReconnectMetric(
    outcome: 'success' | 'failure',
    payload: {
      attemptNo: number;
      maxAttempts: number;
      delayMs: number;
      error?: string;
    },
  ): void {
    const successRate =
      this.reconnectAttemptsTotal > 0
        ? this.reconnectSuccessTotal / this.reconnectAttemptsTotal
        : 0;

    const properties = {
      outcome,
      attemptNo: payload.attemptNo,
      maxAttempts: payload.maxAttempts,
      delayMs: payload.delayMs,
      gateway_reconnect_success_count: this.reconnectSuccessTotal,
      gateway_reconnect_attempt_count: this.reconnectAttemptsTotal,
      gateway_reconnect_success_rate: Number(successRate.toFixed(4)),
      ...(payload.error ? { error: payload.error } : {}),
    };

    logger.debug('[gateway] reconnect metrics', properties);
  }

  /* 记录 OpenClaw 状态快照 */
  recordOpenClawStatus(payload: unknown): void {
    this.capabilityMonitor.recordOpenClawStatus(payload);
  }

  /* 记录 presence 快照 */
  recordPresence(payload: unknown): void {
    this.capabilityMonitor.recordPresence(payload);
  }

  /* 获取 Gateway 诊断快照 */
  private getDiagnosticsSnapshot(): GatewayDiagnosticsSnapshot {
    return {
      consecutiveHeartbeatMisses: this.connectionMonitor.getConsecutiveMisses(),
      lastAliveAt: this.lastAliveAt,
      lastRpcSuccessAt: this.lastRpcSuccessAt,
      lastRpcFailureAt: this.lastRpcFailureAt,
      lastRpcFailureMethod: this.lastRpcFailureMethod,
      lastHeartbeatTimeoutAt: this.lastHeartbeatTimeoutAt,
      lastSocketCloseAt: this.lastSocketCloseAt,
      lastSocketCloseCode: this.lastSocketCloseCode,
      consecutiveRpcFailures: this.consecutiveRpcFailures,
    };
  }

  /* 获取 Gateway 健康汇总 */
  private getHealthSummary(): GatewayHealthSummary {
    return buildGatewayHealthSummary({
      status: this.stateController.getStatus(),
      diagnostics: this.getDiagnosticsSnapshot(),
      lastChannelsStatusOkAt: this.lastChannelsStatusOkAt,
      lastChannelsStatusFailureAt: this.lastChannelsStatusFailureAt,
      platform: process.platform,
    });
  }

  /* 记录 RPC 成功结果 */
  private recordRpcSuccess(request?: PendingGatewayRequest, payload?: unknown): void {
    this.lastAliveAt = Date.now();
    this.lastRpcSuccessAt = this.lastAliveAt;
    this.consecutiveRpcFailures = 0;
    this.recordGatewayAlive();
    if (request && payload !== undefined) {
      const durationMs = Date.now() - request.startedAt;
      this.recordCapabilitySuccess(request.method, payload, durationMs);
    }
  }

  // info 存活信号统一喂给 RecoveryController，重置 90s liveness deadline；
  // deadline 验证探针在途时先暂存，避免 probe 结果覆盖更新鲜的存活证据
  private recordGatewayAlive(): void {
    this.lastAliveAt = Date.now();
    this.clearDeadlineEscalation();
    if (this.deadlineProbeInFlight) {
      this.deferredDeadlineProbeLivenessAt = this.lastAliveAt;
      return;
    }
    this.recoveryController.recordAlive();
  }

  // info deadline 到期后的验证探针：RPC 成功即证明控制面存活，失败则触发升级
  private async probeRecoveryDeadline(): Promise<void> {
    this.deadlineProbeInFlight = true;
    let succeeded = false;
    try {
      await this.rpc('system-presence', {}, GATEWAY_CONTROL_PROBE_TIMEOUT_MS);
      succeeded = true;
    } finally {
      this.deadlineProbeInFlight = false;
      const deferredAliveAt = this.deferredDeadlineProbeLivenessAt;
      this.deferredDeadlineProbeLivenessAt = undefined;
      if (!succeeded && deferredAliveAt !== undefined) {
        this.recoveryController.recordAlive(deferredAliveAt);
      }
    }
  }

  // info 验证探针失败后执行的重启升级：复用 restartGovernor 节流，被抑制时定时重试
  private requestOwnedProcessRecovery(reason: string): void {
    if (!this.ownsProcess || !this.shouldReconnect || this.status.state !== 'running' || this.restartInFlight) {
      return;
    }

    const decision = this.restartGovernor.decide();
    if (!decision.allow) {
      this.deadlineEscalationPending = true;
      if (!this.deadlineEscalationTimer) {
        this.deadlineEscalationTimer = setTimeout(() => {
          this.deadlineEscalationTimer = null;
          if (!this.deadlineEscalationPending) return;
          this.requestOwnedProcessRecovery(reason);
        }, decision.retryAfterMs);
      }
      return;
    }

    this.deadlineEscalationPending = false;
    logger.warn(`[gateway-recovery] escalating owned process restart (reason=${reason})`);
    void (async () => {
      // info 优雅排空优先：deadline 探针判死时进程可能仍在慢速运行（事件环阻塞恢复中），
      // WS 仍打开则先请求 gateway 自行 shutdown——流式会话有机会落盘收尾，
      // 避免强杀打断生成中的回复。假死（2s 内无响应）时照旧走强杀路径。
      // shutdown 成功即进程自行退出，restart 的 stop 分支按已退出处理（kill 变 no-op）。
      if (this.ws?.readyState === WebSocket.OPEN && this.externalShutdownSupported !== false) {
        this.shouldReconnect = false;
        try {
          await this.rpc('shutdown', undefined, 2_000);
          logger.info('[gateway-recovery] graceful shutdown accepted; waiting for exit');
          await new Promise<void>((resolve) => {
            const child = this.process;
            if (!child) return resolve();
            const exitTimer = setTimeout(() => resolve(), 4_000);
            child.once('exit', () => {
              clearTimeout(exitTimer);
              resolve();
            });
          });
        } catch {
          // 假死超时/不支持 shutdown：忽略，走下方强杀路径（原行为）
        }
      }
      await this.restart().catch((error) => {
        logger.warn(`[gateway-recovery] deadline recovery failed (${reason}):`, error);
      });
    })();
  }

  // info 外部托管 Gateway 时只重连传输层，不碰进程
  private requestExternalTransportReconnect(reason: string): void {
    if (this.ownsProcess || !this.shouldReconnect || this.status.state !== 'running') {
      return;
    }

    logger.warn(`[gateway-recovery] reconnecting external transport (${reason})`);
    this.connectionMonitor.clear();
    const socket = this.ws;
    this.ws = null;
    if (socket) {
      try { socket.terminate(); } catch { /* ignore */ }
    }
    clearPendingGatewayRequests(this.pendingRequests, new Error('External Gateway unavailable'));
    this.setStatus({ state: 'stopped', error: 'External Gateway unavailable', gatewayReady: false });
    this.scheduleReconnect();
  }

  private clearDeadlineEscalation(): void {
    this.deadlineEscalationPending = false;
    if (this.deadlineEscalationTimer) {
      clearTimeout(this.deadlineEscalationTimer);
      this.deadlineEscalationTimer = null;
    }
  }

  // info 进程退出/连接断开/stop 时取消恢复状态机
  private cancelDeadlineRecovery(): void {
    this.clearDeadlineEscalation();
    this.recoveryController.stop();
  }

  /* 记录 RPC 失败结果 */
  private recordRpcFailure(requestOrMethod: PendingGatewayRequest | string, error?: unknown): void {
    this.lastRpcFailureAt = Date.now();
    if (typeof requestOrMethod === 'string') {
      this.lastRpcFailureMethod = requestOrMethod;
    } else {
      this.lastRpcFailureMethod = requestOrMethod.method;
      const durationMs = Date.now() - requestOrMethod.startedAt;
      this.recordCapabilityFailure(requestOrMethod.method, error, durationMs);
    }
    this.consecutiveRpcFailures += 1;
  }

  /* 映射 RPC 成功能力 */
  private recordCapabilitySuccess(
    method: string,
    payload: unknown,
    durationMs: number,
  ): void {
    if (method === 'health' || method === 'system.health') {
      this.capabilityMonitor.recordCapabilitySuccess(
        'openclawHealth',
        payload,
        durationMs,
      );
      this.setStatus({ gatewayReady: true, error: undefined });
    } else if (method === 'channels.status') {
      this.lastChannelsStatusOkAt = Date.now();
      this.capabilityMonitor.recordCapabilitySuccess(
        'channels',
        payload,
        durationMs,
      );
    } else if (method === 'doctor.memory.status') {
      this.capabilityMonitor.recordCapabilitySuccess(
        'memory',
        payload,
        durationMs,
      );
    }
  }

  /* 映射 RPC 失败能力 */
  private recordCapabilityFailure(
    method: string,
    error: unknown,
    durationMs: number,
  ): void {
    if (method === 'health' || method === 'system.health') {
      this.capabilityMonitor.recordCapabilityFailure(
        'openclawHealth',
        error,
        durationMs,
      );
      this.setStatus({ gatewayReady: false });
    } else if (method === 'channels.status') {
      this.lastChannelsStatusFailureAt = Date.now();
      this.capabilityMonitor.recordCapabilityFailure(
        'channels',
        error,
        durationMs,
      );
    } else if (method === 'doctor.memory.status') {
      this.capabilityMonitor.recordCapabilityFailure(
        'memory',
        error,
        durationMs,
      );
    }
  }

  /**
   * Update status and emit event
   */
  private setStatus(update: Partial<GatewayStatus>): void {
    this.stateController.setStatus(update);
  }
}
