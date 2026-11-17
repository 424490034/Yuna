import axios from 'axios';
import { NAT_CAPABILITIES } from '../configs/UPnPManager';
import { probeStunServers } from '../utils/stun';
import type {
  NatCapabilities,
  NatDiagnosticPhase,
  NatDiagnosticResult,
  NatDiagnosticsBundle,
  NatDiagnosticsSnapshot,
  NatHealthScore,
  NatPortCheckResult,
  NatSettings,
  PortReachability,
} from '../settings/types';
import { classifyNatType } from './classify';
import { getNetworkSnapshot } from './networkMonitor';
import { NAT_DIAGNOSTICS_STORE_VERSION } from './persistence';
import type { NatDiagnosticsPersistedState } from './persistence';
import type {
  NatEnginePorts,
  NatMappingStatusView,
  PortCheckFn,
  StunProbeFn,
} from './types';

/** 端口检查请求超时（毫秒） */
const PORT_CHECK_TIMEOUT_MS = 5000;
/** STUN 探测超时（毫秒） */
const STUN_TIMEOUT_MS = 4000;
/** 网络变化轮询间隔（毫秒） */
const NETWORK_POLL_MS = 15000;
/** 诊断历史上限 */
const HISTORY_LIMIT = 20;

/** 诊断服务依赖 */
export interface NatDiagnosticsDeps {
  /** 读取 NAT 设置 */
  getSettings: () => NatSettings;
  /** 读取引擎端口 */
  getEngine: () => NatEnginePorts;
  /** 读取映射状态 */
  getMappingStatus: () => NatMappingStatusView;
  /** 重新映射端口 */
  remap: () => Promise<void>;
  /** STUN 探测实现 */
  probeStun?: StunProbeFn;
  /** 端口检查实现 */
  checkPort?: PortCheckFn;
  /** 时钟 */
  now?: () => number;
  /** 状态变化回调 */
  onChanged?: (snapshot: NatDiagnosticsSnapshot) => void;
  initialState?: NatDiagnosticsPersistedState | null;
  persist?: (state: NatDiagnosticsPersistedState) => void;
}

/**
 * 默认端口检查
 * 端点需返回 2xx 表示 externalIp:port 可达
 */
const defaultPortCheck: PortCheckFn = async (
  endpoint,
  externalIp,
  port,
  timeoutMs,
) => {
  const startedAt = Date.now();
  try {
    await axios.get(endpoint, {
      params: { ip: externalIp, port },
      timeout: timeoutMs,
      validateStatus: (status) => status >= 200 && status < 300,
    });
    return {
      reachability: 'reachable',
      elapsedMs: Date.now() - startedAt,
      error: '',
    };
  } catch (error) {
    return {
      reachability: 'unreachable',
      elapsedMs: Date.now() - startedAt,
      error: (error as Error).message,
    };
  }
};

/** 计算健康度 */
const computeHealth = (
  settings: NatSettings,
  btReachability: PortReachability,
  hasExternalIp: boolean,
): NatHealthScore => {
  if (!settings.enabled) {
    return 'poor';
  }
  if (btReachability === 'reachable') {
    return 'good';
  }
  if (btReachability === 'unreachable') {
    return 'poor';
  }
  return hasExternalIp ? 'fair' : 'poor';
};

/** 生成诊断建议 */
const buildRecommendations = (
  settings: NatSettings,
  btReachability: PortReachability,
  hasExternalIp: boolean,
): string[] => {
  const items: string[] = [];
  if (!settings.enabled) {
    items.push('NAT 端口映射已关闭，可启用后重新诊断');
  }
  if (!hasExternalIp) {
    items.push('未获得 STUN 外网地址，请检查 UDP 出站或更换 STUN 服务');
  }
  if (btReachability === 'unreachable') {
    items.push('BT 监听端口不可达，请检查路由器端口映射与防火墙');
  }
  if (settings.preferredProtocol === 'pcp') {
    items.push('PCP 映射失败时，可切换回 UPnP/NAT-PMP 再试');
  }
  if (settings.stunServers.length === 0) {
    items.push('未配置 STUN 服务，NAT 类型检测不可用');
  }
  return items;
};

/** NAT 诊断服务：状态机、调度、网络变化重映射与导出 */
export class NatDiagnosticsService {
  /** 当前阶段 */
  private phase: NatDiagnosticPhase = 'idle';
  /** 是否已启动 */
  private active = false;
  /** 自动诊断定时器 */
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** 网络变化轮询定时器 */
  private networkTimer: ReturnType<typeof setInterval> | undefined;
  /** 进行中的诊断 */
  private inFlight: Promise<NatDiagnosticsSnapshot> | null = null;
  /** 调度指纹 */
  private fingerprint = '';
  /** 最近运行时间 */
  private lastRunAt = 0;
  /** 下次计划运行时间 */
  private nextRunAt = 0;
  /** 最近错误 */
  private lastError = '';
  /** 最近诊断结果 */
  private lastDiagnostic: NatDiagnosticResult | null = null;
  /** 诊断历史 */
  private history: NatDiagnosticResult[] = [];
  /** 本机网络指纹 */
  private networkFingerprint = getNetworkSnapshot().fingerprint;

  private readonly probeStun: StunProbeFn;
  private readonly checkPort: PortCheckFn;
  private readonly now: () => number;

  constructor(private readonly deps: NatDiagnosticsDeps) {
    this.probeStun = deps.probeStun ?? probeStunServers;
    this.checkPort = deps.checkPort ?? defaultPortCheck;
    this.now = deps.now ?? Date.now;
    const initial = deps.initialState;
    if (initial) {
      this.lastRunAt = initial.lastRunAt;
      this.nextRunAt = initial.nextRunAt;
      this.lastError = initial.lastError;
      this.lastDiagnostic = initial.lastDiagnostic;
      this.history = initial.history.slice(0, HISTORY_LIMIT);
    }
  }

  /** 读取能力标记 */
  getCapabilities(): NatCapabilities {
    return { ...NAT_CAPABILITIES };
  }

  /** 获取诊断快照 */
  getSnapshot(): NatDiagnosticsSnapshot {
    const settings = this.deps.getSettings();
    return {
      phase: settings.enabled ? this.phase : 'disabled',
      autoDiagnostic: settings.autoDiagnostic,
      intervalMs: settings.diagnosticIntervalSec * 1000,
      lastRunAt: this.lastRunAt,
      nextRunAt: this.nextRunAt,
      lastDiagnostic: this.lastDiagnostic,
      lastError: this.lastError,
      history: [...this.history],
      capabilities: this.getCapabilities(),
    };
  }

  /** 启动自动诊断与网络变化监听 */
  start(): void {
    if (this.active) {
      return;
    }
    this.active = true;
    this.fingerprint = '';
    this.refresh();
    this.networkTimer = setInterval(() => {
      void this.checkNetworkChange();
    }, NETWORK_POLL_MS);
    this.networkTimer.unref?.();
  }

  /** 停止自动诊断与网络变化监听 */
  stop(): void {
    this.active = false;
    this.fingerprint = '';
    this.clearTimer();
    if (this.networkTimer) {
      clearInterval(this.networkTimer);
      this.networkTimer = undefined;
    }
    if (this.phase !== 'running') {
      this.phase = 'idle';
    }
    this.emit();
    this.persistState();
  }

  /** 设置变化后重新计算调度 */
  refresh(): void {
    if (!this.active) {
      return;
    }
    const settings = this.deps.getSettings();
    const key = JSON.stringify([
      settings.enabled,
      settings.autoDiagnostic,
      settings.diagnosticIntervalSec,
      settings.natTypeDetectionEnabled,
      settings.stunServers,
      settings.portReachabilityCheckEnabled,
      settings.portCheckerEndpoints,
      settings.remapOnNetworkChange,
    ]);
    if (key === this.fingerprint) {
      return;
    }
    this.fingerprint = key;
    this.clearTimer();
    this.schedule();
  }

  /** 执行一次诊断；并发调用复用同一任务 */
  runDiagnostic(): Promise<NatDiagnosticsSnapshot> {
    if (this.inFlight) {
      return this.inFlight;
    }
    this.inFlight = this.runOnce().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  /** 导出诊断包 */
  exportBundle(): NatDiagnosticsBundle {
    const generatedAt = this.now();
    const payload = {
      generatedAt,
      engine: this.deps.getEngine(),
      mapping: this.deps.getMappingStatus(),
      snapshot: this.getSnapshot(),
    };
    return {
      filename: `nat-diagnostics-${generatedAt}.json`,
      content: JSON.stringify(payload, null, 2),
    };
  }

  /** 网络变化检测后重映射 */
  private async checkNetworkChange(): Promise<void> {
    const settings = this.deps.getSettings();
    if (
      !settings.enabled ||
      !settings.remapOnNetworkChange ||
      this.phase === 'running'
    ) {
      return;
    }
    const next = getNetworkSnapshot().fingerprint;
    if (next === this.networkFingerprint) {
      return;
    }
    this.networkFingerprint = next;
    try {
      await this.deps.remap();
    } catch (error) {
      this.lastError = `网络变化后映射失败：${(error as Error).message}`;
      this.emit();
      this.persistState();
    }
  }

  /** 执行诊断主体 */
  private async runOnce(): Promise<NatDiagnosticsSnapshot> {
    const startedAt = this.now();
    const settings = this.deps.getSettings();
    this.phase = 'running';
    this.lastError = '';
    this.emit();

    const engine = this.deps.getEngine();
    const mapping = this.deps.getMappingStatus();
    const errors: string[] = [];

    let samples: Awaited<ReturnType<StunProbeFn>>['samples'] = [];
    if (settings.natTypeDetectionEnabled) {
      try {
        const probe = await this.probeStun(
          settings.stunServers,
          STUN_TIMEOUT_MS,
        );
        samples = probe.samples;
        probe.failures.forEach((failure) => {
          errors.push(`STUN ${failure.server}：${failure.error}`);
        });
      } catch (error) {
        errors.push(`STUN 探测失败：${(error as Error).message}`);
      }
      if (samples.length === 0) {
        errors.push('没有可用的 STUN 响应');
      }
    }

    const network = getNetworkSnapshot();
    const externalIp = samples[0]?.ip ?? '';
    const portChecks: NatPortCheckResult[] = [];
    let btReachability: PortReachability = 'unknown';
    if (
      settings.portReachabilityCheckEnabled &&
      settings.portCheckerEndpoints.length > 0 &&
      externalIp
    ) {
      // 端口检查仅代表 TCP，DHT 的 UDP 可达性保持 unknown
      for (const endpoint of settings.portCheckerEndpoints) {
        try {
          const checked = await this.checkPort(
            endpoint,
            externalIp,
            engine.btPort,
            PORT_CHECK_TIMEOUT_MS,
          );
          portChecks.push({
            endpoint,
            reachability: checked.reachability,
            elapsedMs: checked.elapsedMs,
            error: checked.error,
          });
          if (checked.reachability === 'reachable') {
            btReachability = 'reachable';
            break;
          }
          if (checked.reachability === 'unreachable') {
            btReachability = 'unreachable';
          }
        } catch (error) {
          portChecks.push({
            endpoint,
            reachability: 'unreachable',
            elapsedMs: 0,
            error: (error as Error).message,
          });
          btReachability = 'unreachable';
        }
      }
    }

    const result: NatDiagnosticResult = {
      runAt: startedAt,
      elapsedMs: this.now() - startedAt,
      natType: classifyNatType(samples, network.addresses),
      externalIp,
      externalPort: samples[0]?.port ?? 0,
      gateway: settings.gateway || mapping.gateway || '',
      protocolAvailability: {
        upnp: NAT_CAPABILITIES.upnp,
        natpmp: NAT_CAPABILITIES.natpmp,
        pcp: NAT_CAPABILITIES.pcp,
      },
      portReachability: {
        btListenPort: btReachability,
        dhtListenPort: 'unknown',
      },
      portChecks,
      stunSampleCount: samples.length,
      healthScore: computeHealth(settings, btReachability, externalIp.length > 0),
      recommendations: buildRecommendations(
        settings,
        btReachability,
        externalIp.length > 0,
      ),
      errors,
    };

    this.lastDiagnostic = result;
    this.history = [result, ...this.history].slice(0, HISTORY_LIMIT);
    this.lastRunAt = startedAt;
    this.lastError = errors[0] ?? '';
    this.phase = errors.length > 0 && samples.length === 0 ? 'failed' : 'succeeded';
    this.nextRunAt = settings.autoDiagnostic
      ? this.now() + settings.diagnosticIntervalSec * 1000
      : 0;
    this.emit();
    this.schedule();
    this.persistState();
    return this.getSnapshot();
  }

  /** 安排下一次自动诊断 */
  private schedule(): void {
    this.clearTimer();
    const settings = this.deps.getSettings();
    const canRun =
      this.active &&
      settings.enabled &&
      settings.autoDiagnostic &&
      ((settings.natTypeDetectionEnabled && settings.stunServers.length > 0) ||
        (settings.portReachabilityCheckEnabled &&
          settings.portCheckerEndpoints.length > 0));
    if (!canRun) {
      this.nextRunAt = 0;
      if (this.phase === 'idle' || this.phase === 'scheduled') {
        this.phase = 'idle';
      }
      this.emit();
      this.persistState();
      return;
    }
    this.nextRunAt = this.now() + settings.diagnosticIntervalSec * 1000;
    this.timer = setTimeout(() => {
      void this.runDiagnostic();
    }, settings.diagnosticIntervalSec * 1000);
    this.timer.unref?.();
    if (this.phase === 'idle') {
      this.phase = 'scheduled';
    }
    this.emit();
    this.persistState();
  }

  /** 清理定时器 */
  private clearTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  /** 上报状态变化 */
  private persistState(): void {
    if (!this.deps.persist) {
      return;
    }
    try {
      this.deps.persist({
        version: NAT_DIAGNOSTICS_STORE_VERSION,
        lastRunAt: this.lastRunAt,
        nextRunAt: this.nextRunAt,
        lastError: this.lastError,
        lastDiagnostic: this.lastDiagnostic,
        history: [...this.history],
      });
    } catch {
      // 持久化失败不影响诊断主流程
    }
  }

  private emit(): void {
    this.deps.onChanged?.(this.getSnapshot());
  }
}
