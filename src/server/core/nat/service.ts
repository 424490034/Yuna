import { NAT_DIAGNOSTICS_STORE_VERSION } from '../../../main/utils/aria2/natDiagnostics/persistence';
import { probeStunServers } from '../../../main/utils/aria2/utils/stun';
import type { NatDiagnosticResult } from '../../../main/utils/aria2/settings/types';
import { NAT_CAPABILITIES } from './capabilities';
import { defaultPortCheck, runNatDiagnostic } from './diagnosticsRun';
import type {
  NatDiagnosticsPersistedState,
  NatDiagnosticsSnapshot,
  NatRefreshResult,
  NatServiceDeps,
  NatStatusView,
  PortCheckFn,
  StunProbeFn,
} from './types';

/** 诊断历史上限 */
const HISTORY_LIMIT = 20;

/**
 * Headless NAT 服务
 * 复用桌面端 STUN 探测、NAT 类型分类与网络快照纯逻辑，
 * 设置、引擎端口、映射状态、持久化与重映射全部由注入接口提供。
 */
export class NatService {
  /** 当前诊断阶段 */
  private phase: NatStatusView['phase'] = 'idle';
  /** 进行中的诊断任务 */
  private inFlight: Promise<NatDiagnosticsSnapshot> | null = null;
  /** 最近运行时间 */
  private lastRunAt = 0;
  /** 最近错误 */
  private lastError = '';
  /** 最近诊断结果 */
  private lastDiagnostic: NatDiagnosticResult | null = null;
  /** 诊断历史 */
  private history: NatDiagnosticResult[] = [];

  private readonly probeStun: StunProbeFn;
  private readonly checkPort: PortCheckFn;
  private readonly now: () => number;

  constructor(private readonly deps: NatServiceDeps) {
    this.probeStun = deps.probeStun ?? probeStunServers;
    this.checkPort = deps.checkPort ?? defaultPortCheck;
    this.now = deps.now ?? Date.now;
    const initial = deps.initialState;
    if (initial) {
      this.lastRunAt = initial.lastRunAt;
      this.lastError = initial.lastError;
      this.lastDiagnostic = initial.lastDiagnostic;
      this.history = initial.history.slice(0, HISTORY_LIMIT);
    }
  }

  /**
   * 读取能力声明
   * @returns 能力声明副本
   */
  getCapabilities(): NatStatusView['capabilities'] {
    return { ...NAT_CAPABILITIES };
  }

  /**
   * 查询映射与诊断状态
   * @returns NAT 状态
   */
  getStatus(): NatStatusView {
    const settings = this.deps.getSettings();
    return {
      settings,
      engine: this.deps.getEngine(),
      mapping: this.deps.getMappingStatus(),
      phase: settings.enabled ? this.phase : 'disabled',
      capabilities: this.getCapabilities(),
    };
  }

  /**
   * 获取诊断快照
   * @returns 诊断快照
   */
  getSnapshot(): NatDiagnosticsSnapshot {
    const settings = this.deps.getSettings();
    return {
      phase: settings.enabled ? this.phase : 'disabled',
      autoDiagnostic: settings.autoDiagnostic,
      intervalMs: settings.diagnosticIntervalSec * 1000,
      lastRunAt: this.lastRunAt,
      nextRunAt: 0,
      lastDiagnostic: this.lastDiagnostic,
      lastError: this.lastError,
      history: [...this.history],
      capabilities: this.getCapabilities(),
    };
  }

  /**
   * 执行一次诊断，并发调用复用同一任务
   * @returns 诊断快照
   */
  runDiagnostic(): Promise<NatDiagnosticsSnapshot> {
    if (this.inFlight) {
      return this.inFlight;
    }
    this.inFlight = this.runOnce().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  /**
   * 刷新端口映射并返回最新状态
   * @returns 刷新结果
   */
  async refreshMapping(): Promise<NatRefreshResult> {
    const remappedAt = this.now();
    try {
      await this.deps.remap();
    } catch (error) {
      this.lastError = `端口映射刷新失败：${
        error instanceof Error ? error.message : String(error)
      }`;
      this.persistState();
      throw error;
    }
    this.persistState();
    return {
      remappedAt,
      engine: this.deps.getEngine(),
      mapping: this.deps.getMappingStatus(),
    };
  }

  /**
   * 导出诊断包
   * @returns 文件名与 JSON 内容
   */
  exportBundle(): { filename: string; content: string } {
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

  /**
   * 执行诊断主体
   * @returns 诊断快照
   */
  private async runOnce(): Promise<NatDiagnosticsSnapshot> {
    const settings = this.deps.getSettings();
    this.phase = 'running';
    this.lastError = '';

    const result = await runNatDiagnostic({
      settings,
      engine: this.deps.getEngine(),
      mapping: this.deps.getMappingStatus(),
      probeStun: this.probeStun,
      checkPort: this.checkPort,
      now: this.now,
    });

    this.lastDiagnostic = result;
    this.history = [result, ...this.history].slice(0, HISTORY_LIMIT);
    this.lastRunAt = result.runAt;
    this.lastError = result.errors[0] ?? '';
    this.phase =
      result.errors.length > 0 && result.stunSampleCount === 0
        ? 'failed'
        : 'succeeded';
    this.persistState();
    return this.getSnapshot();
  }

  /**
   * 持久化诊断状态
   */
  private persistState(): void {
    if (!this.deps.persist) {
      return;
    }
    try {
      this.deps.persist({
        version: NAT_DIAGNOSTICS_STORE_VERSION,
        lastRunAt: this.lastRunAt,
        nextRunAt: 0,
        lastError: this.lastError,
        lastDiagnostic: this.lastDiagnostic,
        history: [...this.history],
      });
    } catch {
      // 持久化失败不影响诊断主流程
    }
  }
}

/** 便于调用方恢复诊断状态的重导出 */
export type { NatDiagnosticsPersistedState };
