/**
 * DAP 会话管理
 *
 * 口径：
 * - 每线程一个活跃调试会话，支持多会话并存查询；
 * - 启动/附加均完成 initialize → 配置 → configurationDone 全流程；
 * - 继续/步进等待 stopped 事件，超时返回 running 状态而不阻塞；
 * - 反向 runInTerminal 直接拉起终端命令并返回进程号。
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { startDapSession, type DapHostSession, type DapRequestOptions } from './dapHost';
import { resolveExecutable, type DapAdapterDefinition } from './dapAdapters';
import {
  loadDapAdapterConfigs,
  selectAttachAdapter,
  selectLaunchAdapter,
} from './dapConfigCore';
import { startDapSocketSession } from './dapSocketCore';
import { recordConnectionFailure } from '../observability/connectionObservabilityCore';
import {
  installDapReverseRequestHandlers,
  runDapTerminalProgram,
} from './dapReverseRequestCore';
import { fetchDapVariableTree } from './dapEvalCore';
import {
  DapSessionPool,
  buildDapSessionSignature,
  type DapPoolDiscardEvent,
  type DapPoolEntry,
  type DapSessionPoolOptions,
} from './dapSessionPool';
import {
  DapReuseCapabilityRegistry,
  type DapReuseProbeResult,
} from './dapReuseCapability';
import {
  DapReuseObservability,
  DapReuseTimeoutError,
  isDapReuseTimeoutError,
  type DapReuseSnapshot,
} from './dapReuseObservability';
import {
  DAP_REUSE_DEFAULT_POLICY,
  loadDapReusePolicy,
  type DapReusePolicy,
} from './dapReusePolicy';
import { aiLogger } from '../../../logger';

/** 会话状态 */
export type DapState = 'launching' | 'configuring' | 'stopped' | 'running' | 'terminated';

/** 会话摘要 */
export interface DapSessionSummary {
  /** 会话 id */
  id: string;
  /** 所属线程 */
  threadId: string;
  /** 适配器 id */
  adapter: string;
  /** 目标程序 */
  program: string;
  /** 状态 */
  state: DapState;
  /** 状态别名（保持字段命名一致） */
  status: DapState;
  /** 工作目录 */
  cwd: string;
  /** 启动时间（ISO） */
  launchedAt: string;
  /** 最近使用时间（ISO） */
  lastUsedAt: string;
  /** 适配器能力 */
  capabilities: Record<string, unknown>;
  /** 停止原因 */
  stopReason?: string;
  /** 停止说明 */
  stopDescription?: string;
  /** 停止线程 */
  dapThreadId?: number;
  /** 停止帧 */
  frameId?: number;
  /** 停止帧名 */
  frameName?: string;
  /** 停止源文件 */
  source?: string;
  /** 停止行号 */
  line?: number;
  /** 停止列号 */
  column?: number;
  /** 指令指针 */
  instructionPointerReference?: string;
  /** 断点文件数 */
  breakpointFiles: number;
  /** 源断点总数 */
  breakpointCount: number;
  /** 函数断点总数 */
  functionBreakpointCount: number;
  /** 输出字节数 */
  outputBytes: number;
  /** 输出是否截断 */
  outputTruncated: boolean;
  /** 适配器退出码 */
  exitCode: number | null;
  /** 是否仍需 configurationDone */
  needsConfigurationDone: boolean;
  /** 父会话线程（子会话时存在） */
  parentThreadId?: string;
  /** 子会话线程（用于级联清理与激活回退） */
  childSessionIds?: string[];
}

/** 继续/步进结论 */
export interface DapContinueOutcome {
  /** 状态 */
  state: DapState;
  /** 是否超时（仍在运行） */
  timedOut: boolean;
  /** 停止原因 */
  stopReason?: string;
  /** 停止线程 */
  dapThreadId?: number;
  /** 停止帧 */
  frameId?: number;
}

/** 会话状态变更种类 */
export type DapSessionChangeKind =
  | 'stopped'
  | 'continued'
  | 'exited'
  | 'terminated'
  | 'sessionListChanged'
  | 'breakpointsChanged';

/** 会话状态变更通知 */
export interface DapSessionChange {
  /** 变更种类 */
  kind: DapSessionChangeKind;
  /** 关联会话摘要（pending 断点变更无会话时缺省） */
  summary?: DapSessionSummary;
  /** 变更所属线程（pending 断点变更无会话摘要时使用） */
  threadId?: string;
}

/** 会话状态变更监听器 */
export type DapSessionChangeListener = (change: DapSessionChange) => void;

/** 源码断点条目（对外只读视图，file 恒为绝对路径） */
export interface DapBreakpointItem {
  /** 源文件（绝对路径） */
  file: string;
  /** 行号 */
  line: number;
  /** 条件 */
  condition?: string;
  /** 命中条件 */
  hitCondition?: string;
  /** 适配器是否确认 */
  verified?: boolean;
  /** 未确认原因 */
  message?: string;
}

/** 断点输入 */
export interface DapSourceBreakpointInput {
  /** 源文件 */
  file: string;
  /** 行号 */
  line: number;
  /** 条件 */
  condition?: string;
  /** 命中条件 */
  hitCondition?: string;
  /** 适配器是否确认 */
  verified?: boolean;
  /** 未确认原因 */
  message?: string;
}

/** DAP 进程拉起审批请求 */
export interface DapProcessApprovalRequest {
  /** 动作类型 */
  action: 'launch' | 'attach' | 'runInTerminal' | 'startDebugging';
  /** 展示摘要（命令/目标/端口/进程号） */
  summary: string;
}

/** DAP 进程拉起审批回调：返回 true 才允许创建进程 */
export type DapProcessApproval = (
  request: DapProcessApprovalRequest,
) => Promise<boolean>;

/** 启动输入 */
export interface DapLaunchInput {
  /** 所属线程 */
  threadId: string;
  /** 程序路径 */
  program: string;
  /** 程序参数 */
  args?: readonly string[];
  /** 工作目录 */
  cwd: string;
  /** 适配器 id */
  adapter?: string;
  /** 启动附加参数 */
  launchArgs?: Record<string, unknown>;
  /** 初始断点 */
  breakpoints?: readonly DapSourceBreakpointInput[];
  /** 函数断点 */
  functionBreakpoints?: readonly string[];
  /** 请求超时（毫秒） */
  timeoutMs?: number;
  /** 中止信号 */
  signal?: AbortSignal;
  /** 自定义适配器命令（覆盖内置登记表） */
  customAdapter?: {
    /** 可执行命令 */
    command: string;
    /** 固定参数 */
    args?: readonly string[];
    /** 传输模式 */
    transport?: 'stdio' | 'socket' | 'reverse';
  };
  /** 父会话线程（适配器发起的子会话） */
  parentThreadId?: string;
  /** 调用方已完成用户审批（聊天工具门禁通过后置 true） */
  processApproved?: boolean;
  /** 反向请求审批回调（runInTerminal/startDebugging） */
  approveReverseRequest?: DapProcessApproval;
}

/** 附加输入 */
export interface DapAttachInput {
  /** 所属线程 */
  threadId: string;
  /** 适配器 id（缺省按端口/附加默认值自动选择） */
  adapter?: string;
  /** 工作目录 */
  cwd: string;
  /** 主机 */
  host?: string;
  /** 端口 */
  port?: number;
  /** 进程号 */
  pid?: number;
  /** 附加附加参数 */
  attachArgs?: Record<string, unknown>;
  /** 请求超时 */
  timeoutMs?: number;
  /** 中止信号 */
  signal?: AbortSignal;
  /** 父会话线程 */
  parentThreadId?: string;
  /** 调用方已完成用户审批（聊天工具门禁通过后置 true） */
  processApproved?: boolean;
  /** 反向请求审批回调（runInTerminal/startDebugging） */
  approveReverseRequest?: DapProcessApproval;
}

/** 托管会话 */
interface ManagedSession {
  /** 摘要 */
  summary: DapSessionSummary;
  /** 宿主 */
  host: DapHostSession;
  /** 工作目录 */
  cwd: string;
  /** 源断点（绝对路径 → 行断点） */
  sourceBreakpoints: Map<string, DapSourceBreakpointInput[]>;
  /** 函数断点 */
  functionBreakpoints: Map<string, { condition?: string }>;
  /** 指令断点 */
  instructionBreakpoints: Map<
    string,
    { reference: string; offset: number; condition?: string; hitCondition?: string }
  >;
  /** 数据断点 */
  dataBreakpoints: Map<
    string,
    { dataId: string; accessType: string; condition?: string; hitCondition?: string }
  >;
  /** 父会话线程 */
  parentThreadId?: string;
  /** 反向请求审批回调（runInTerminal/startDebugging） */
  approveReverseRequest?: DapProcessApproval;
  /** 子会话线程集合 */
  children: Set<string>;
  /** 终端输出订阅清理 */
  disposeOutput?: () => void;
  /** 状态机监听清理 */
  disposeStateMachine?: () => void;
  /** 反向请求处理器清理 */
  disposeReverseHandlers?: () => void;
  /** 断点变更串行队列 */
  breakpointQueue: Promise<void>;
  /** 待同步源码断点文件集合 */
  sourceSyncDirty: Set<string>;
  /** 源码断点同步等待者（按绝对路径聚合） */
  sourceSyncWaiters: Map<string, SourceSyncWaiter[]>;
  /** 源码断点同步是否已排程 */
  sourceSyncScheduled: boolean;
  /** 调试目标退出码（DAP exited 事件捕获） */
  debuggeeExitCode?: number;
  /** 退出收尾定时器（grace 窗口后强制清理） */
  exitGraceTimer?: NodeJS.Timeout;
  /** 启动签名（会话复用键） */
  signature?: string;
  /** 是否允许自然结束后入池复用 */
  reuseEligible?: boolean;
  /** 复用的池条目（来自池时存在） */
  poolEntry?: DapPoolEntry<DapHostSession, DapPoolPayload>;
  /** 复用时预置的 launch 载荷 */
  launchPayload?: Record<string, unknown>;
  /** 复用能力缓存键 */
  reuseCacheKey?: string;
  /** 命令版本令牌 */
  reuseVersionToken?: string;
  /** 能力探测是否允许复用 */
  reuseSupported?: boolean;
}

/** 池化会话复用载荷 */
interface DapPoolPayload extends Record<string, unknown> {
  /** 适配器能力 */
  capabilities: Record<string, unknown>;
  /** launch 请求载荷 */
  launchPayload: Record<string, unknown>;
  /** 上一轮断点队列（复用时先等其落定） */
  settle: Promise<void>;
  /** 上一轮已设置的源断点文件 */
  sourceFiles: string[];
  /** 上一轮已设置的函数断点 */
  functionBreakpoints: string[];
  /** 上一轮已设置的指令断点 */
  instructionBreakpoints: Array<{
    reference: string;
    offset: number;
    condition?: string;
    hitCondition?: string;
  }>;
  /** 上一轮已设置的数据断点 */
  dataBreakpoints: Array<{
    dataId: string;
    accessType: string;
    condition?: string;
    hitCondition?: string;
  }>;
}

/** 源码断点同步等待者 */
interface SourceSyncWaiter {
  /** 成功回调（主会话响应体） */
  resolve: (body: Record<string, unknown> | undefined) => void;
  /** 失败回调 */
  reject: (error: Error) => void;
}

/** 默认启动等待停止时长（毫秒） */
const DEFAULT_STOP_WAIT_MS = 3000;

/** debuggee 退出后的收尾宽限窗口（毫秒） */
const EXIT_GRACE_MS = 300;

/** 适配器 terminated 事件后的强制清理延迟（毫秒） */
const TERMINATED_FLUSH_MS = 50;

/** 复用会话等待再次 initialized 的上限（毫秒，超时按已初始化继续） */
const REUSE_INITIALIZED_WAIT_MS = 200;

/** 复用前等待上一轮断点队列落定的上限（毫秒，超时回退全量启动） */
const REUSE_SETTLE_WAIT_MS = 300;

/** 复用会话断点重建上限（毫秒，超时回退全量启动） */
const REUSE_BREAKPOINT_TIMEOUT_MS = 600;

/**
 * 限时执行复用步骤，超时抛错以触发全量回退。
 * @param promise 待执行步骤
 * @param timeoutMs 超时毫秒数
 * @param message 超时错误信息
 * @returns 步骤结果
 */
function withDapTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new DapReuseTimeoutError(message)), timeoutMs);
    timer.unref?.();
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** 断点文件归一（斜杠统一，供跨平台比较） */
function normalizeBreakpointFile(file: string): string {
  return file.replace(/\\/g, '/');
}

/** 转换为对外断点条目 */
function toBreakpointItem(file: string, entry: DapSourceBreakpointInput): DapBreakpointItem {
  return {
    file,
    line: entry.line,
    ...(entry.condition ? { condition: entry.condition } : {}),
    ...(entry.hitCondition ? { hitCondition: entry.hitCondition } : {}),
    ...(entry.verified !== undefined ? { verified: entry.verified } : {}),
    ...(entry.message ? { message: entry.message } : {}),
  };
}

/** 断点排序（文件 → 行号） */
function sortBreakpointItems(items: DapBreakpointItem[]): DapBreakpointItem[] {
  return items.sort((left, right) => {
    const byFile = normalizeBreakpointFile(left.file).localeCompare(
      normalizeBreakpointFile(right.file),
    );
    return byFile !== 0 ? byFile : left.line - right.line;
  });
}

/** 合并启动初始断点与待应用断点（显式入参优先，去重键为文件+行号） */
function mergeLaunchBreakpoints(
  initial: readonly DapSourceBreakpointInput[],
  pending: readonly DapBreakpointItem[],
): DapSourceBreakpointInput[] {
  const merged: DapSourceBreakpointInput[] = [...initial];
  const seen = new Set(
    initial.map((entry) => `${normalizeBreakpointFile(entry.file)}\u0000${entry.line}`),
  );
  for (const item of pending) {
    const key = `${normalizeBreakpointFile(item.file)}\u0000${item.line}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    merged.push({
      file: item.file,
      line: item.line,
      ...(item.condition ? { condition: item.condition } : {}),
      ...(item.hitCondition ? { hitCondition: item.hitCondition } : {}),
    });
  }
  return merged;
}

/** 会话管理器选项 */
export interface DapSessionManagerOptions {
  /** 复用策略程序化覆盖（优先级最高） */
  reusePolicy?: Partial<DapReusePolicy>;
  /** 复用可观测器（测试注入） */
  reuseObservability?: DapReuseObservability;
  /** 复用汇总日志出口（缺省不输出） */
  reuseLogSink?: (line: string) => void;
  /** 空闲池选项（测试注入） */
  idlePoolOptions?: DapSessionPoolOptions<DapHostSession, DapPoolPayload>;
}

/** 管理器级复用快照 */
export interface DapReuseManagerSnapshot extends DapReuseSnapshot {
  /** 当前空闲池条目数 */
  idleSessions: number;
  /** 能力缓存条目数 */
  capabilityCacheEntries: number;
  /** 当前生效的复用策略 */
  policy: DapReusePolicy;
}

/** 会话管理器 */
export class DapSessionManager {
  /** 线程 → 会话 */
  private readonly sessions = new Map<string, ManagedSession>();
  /** 线程 → 待应用断点（未启动会话时暂存，launch 时合并应用） */
  private readonly pendingBreakpoints = new Map<
    string,
    Map<string, DapSourceBreakpointInput[]>
  >();
  /** 活跃线程 */
  private activeThreadId: string | undefined;
  /** 空闲清理定时器 */
  private cleanupTimer: NodeJS.Timeout | undefined;
  /** 会话状态变更监听器集合 */
  private readonly changeListeners = new Set<DapSessionChangeListener>();
  /** 空闲会话复用池 */
  private readonly idlePool: DapSessionPool<DapHostSession, DapPoolPayload>;
  /** 复用能力注册表（声明 + 观测缓存） */
  private readonly reuseCapabilities: DapReuseCapabilityRegistry;
  /** 复用可观测器 */
  private readonly reuseObservability: DapReuseObservability;
  /** 复用策略程序化覆盖 */
  private readonly reusePolicyOverrides: Partial<DapReusePolicy> | undefined;
  /** 当前生效的复用策略 */
  private reusePolicy: DapReusePolicy;

  /**
   * @param options 管理器选项
   */
  constructor(options: DapSessionManagerOptions = {}) {
    this.reuseObservability =
      options.reuseObservability ??
      new DapReuseObservability(
        options.reuseLogSink ? { logSink: options.reuseLogSink } : {},
      );
    this.reusePolicyOverrides = options.reusePolicy;
    this.reusePolicy = {
      ...DAP_REUSE_DEFAULT_POLICY,
      ...(options.reusePolicy ?? {}),
    };
    this.idlePool = new DapSessionPool<DapHostSession, DapPoolPayload>({
      ...(options.idlePoolOptions ?? {}),
      onDiscard: (event) => this.handlePoolDiscard(event),
    });
    this.reuseCapabilities = new DapReuseCapabilityRegistry();
    this.reuseCapabilities.configure({
      maxEntries: this.reusePolicy.capabilityCacheMax,
      ttlMs: this.reusePolicy.capabilityCacheTtlMs,
    });
  }

  /** 订阅会话状态变更（返回退订函数） */
  onChange(listener: DapSessionChangeListener): () => void {
    this.changeListeners.add(listener);
    return () => {
      this.changeListeners.delete(listener);
    };
  }

  /** 通知会话状态变更（监听器异常互不影响） */
  private notifyChange(kind: DapSessionChangeKind, managed: ManagedSession): void {
    if (this.changeListeners.size === 0) {
      return;
    }
    let summary: DapSessionSummary;
    try {
      summary = this.snapshot(managed);
    } catch {
      return;
    }
    this.emitChange({ kind, summary });
  }

  /** 通知断点变更（无会话的 pending 变更只携带线程） */
  private notifyBreakpointsChanged(threadId: string, managed?: ManagedSession): void {
    if (this.changeListeners.size === 0) {
      return;
    }
    let summary: DapSessionSummary | undefined;
    if (managed) {
      try {
        summary = this.snapshot(managed);
      } catch {
        summary = undefined;
      }
    }
    this.emitChange({
      kind: 'breakpointsChanged',
      threadId,
      ...(summary !== undefined ? { summary } : {}),
    });
  }

  /** 分发变更（单个监听器异常不影响其余监听器） */
  private emitChange(change: DapSessionChange): void {
    for (const listener of [...this.changeListeners]) {
      try {
        listener(change);
      } catch {
        // info 单个监听器异常不影响其余监听器
      }
    }
  }

  /** 读取活跃会话 */
  getActiveSession(threadId?: string): DapSessionSummary | null {
    const managed = this.resolveSession(threadId);
    return managed ? this.snapshot(managed) : null;
  }

  /** 列出全部会话 */
  listSessions(): DapSessionSummary[] {
    return [...this.sessions.values()].map((managed) => this.snapshot(managed));
  }

  /** 切换活跃会话（存在时生效） */
  activateSession(threadId: string): boolean {
    if (!this.sessions.has(threadId)) {
      return false;
    }
    this.activeThreadId = threadId;
    return true;
  }

  /** 读取能力 */
  getCapabilities(threadId?: string): Record<string, unknown> | null {
    return this.resolveSession(threadId)?.summary.capabilities ?? null;
  }

  /** 刷新会话的反向请求审批回调（每轮工具调用注入最新交互上下文） */
  setReverseApproval(threadId: string, handler: DapProcessApproval): void {
    const managed = this.sessions.get(threadId);
    if (managed) {
      managed.approveReverseRequest = handler;
    }
  }

  /** 启动调试 */
  async launch(input: DapLaunchInput): Promise<DapSessionSummary> {
    // info 进程边界审批：未经调用方用户确认不得静默拉起调试进程
    if (input.processApproved !== true) {
      throw new Error('DAP 启动需要用户审批');
    }
    this.ensureCleanupTimer();
    // info 先回收/池化已结束会话，再把其断点转回待应用表后取快照
    if (!input.parentThreadId) {
      this.ensureLaunchSlot();
    }
    const pendingBreakpoints = this.listPendingBreakpoints(input.threadId);
    const configs = loadDapAdapterConfigs(input.cwd);
    // info 子会话不参与复用；根会话按工作区配置解析复用策略
    const reusePolicy = input.parentThreadId ? undefined : this.resolveReusePolicy(input.cwd);
    let adapter: DapAdapterDefinition;
    let commandPath: string;
    if (input.customAdapter) {
      const normalizedCommand = resolveExecutable(input.customAdapter.command);
      if (!normalizedCommand) {
        throw new Error(`调试适配器不可用：${input.customAdapter.command}`);
      }
      adapter = {
        id: 'custom',
        command: input.customAdapter.command,
        args: input.customAdapter.args ?? [],
        fileTypes: [],
        rootMarkers: [],
        ...(input.customAdapter.transport
          ? { transport: input.customAdapter.transport }
          : {}),
      };
      commandPath = normalizedCommand;
    } else {
      const selection = selectLaunchAdapter({
        program: input.program,
        cwd: input.cwd,
        ...(input.adapter ? { adapterId: input.adapter } : {}),
        configs,
      });
      if (selection.kind === 'none') {
        throw new Error('未找到可用的调试适配器，请先安装（debugpy/dlv/gdb/lldb-dap 等）或在 dap.json 中配置');
      }
      if (selection.kind === 'unavailable') {
        throw new Error(`调试适配器不可用：${selection.adapter.command}（请先安装 ${selection.adapter.id}）`);
      }
      adapter = selection.adapter;
      commandPath = selection.commandPath;
    }
    const programPath = await this.validateProgram(input.program, input.cwd, adapter);
    // info dlv：目录或 .go 源文件按包调试，其余按已编译二进制运行
    const programStat = await fs.stat(programPath).catch(() => null);
    const launchOverrides =
      adapter.id === 'dlv'
        ? programStat?.isDirectory() || path.extname(programPath).toLowerCase() === '.go'
          ? { mode: 'debug' }
          : { mode: 'exec' }
        : {};
    const portToken = '${port}';
    const hasPortToken = adapter.args.some((arg) => arg.includes(portToken));
    const args = hasPortToken
      ? adapter.args.filter((arg) => !arg.includes(portToken))
      : adapter.args;
    // info launch 载荷在复用与非复用路径保持一致，签名变化即触发重建
    const launchPayload: Record<string, unknown> = {
      ...(adapter.launchDefaults ?? {}),
      ...launchOverrides,
      ...(input.launchArgs ?? {}),
      program: programPath,
      cwd: input.cwd,
      ...(input.args !== undefined ? { args: [...input.args] } : {}),
    };
    const signature = input.parentThreadId
      ? undefined
      : buildDapSessionSignature({
          adapterId: adapter.id,
          command: commandPath,
          args,
          cwd: input.cwd,
          program: programPath,
          ...(adapter.transport ? { transport: adapter.transport } : {}),
          launch: launchPayload,
        });
    const reuseCapability =
      signature && reusePolicy?.enabled === true
        ? this.probeReuseCapability({
            adapter,
            commandPath,
            custom: input.customAdapter !== undefined,
          })
        : undefined;
    let reuseSupported = reuseCapability?.supported === true;
    if (signature && reuseCapability && reuseSupported) {
      const pooled = this.idlePool.acquire(signature);
      if (pooled) {
        try {
          const revived = await this.reviveLaunch({
            entry: pooled,
            input,
            pendingBreakpoints,
            launchPayload,
            adapterId: adapter.id,
            programPath,
            reuseCacheKey: reuseCapability.cacheKey,
            reuseVersionToken: reuseCapability.versionToken,
          });
          this.reuseCapabilities.record({
            cacheKey: reuseCapability.cacheKey,
            versionToken: reuseCapability.versionToken,
            supported: true,
          });
          this.reuseObservability.recordHit();
          return revived;
        } catch (error) {
          // info 复用失败：按版本记住不支持，丢弃池条目后回退全量启动
          reuseSupported = false;
          this.reuseCapabilities.record({
            cacheKey: reuseCapability.cacheKey,
            versionToken: reuseCapability.versionToken,
            supported: false,
          });
          this.idlePool.discard(pooled, 'fallback');
          this.reuseObservability.recordFallback({
            reason: error instanceof Error ? error.message : String(error),
            timedOut: isDapReuseTimeoutError(error),
          });
        }
      } else {
        // info 能力允许复用但池内无可用会话：计入未命中
        this.reuseObservability.recordMiss();
      }
    }
    this.disposeThread(input.threadId);
    // info 回连模式：宿主监听随机端口，适配器以 --client-addr 拨回
    const host =
      adapter.transport === 'reverse'
        ? await startDapSocketSession({
            command: commandPath,
            args,
            cwd: input.cwd,
            ...(input.timeoutMs ? { timeoutMs: input.timeoutMs } : {}),
          })
        : await startDapSession({
            command: commandPath,
            args,
            program: programPath,
            cwd: input.cwd,
            autoHandshake: false,
            ...(input.timeoutMs ? { timeoutMs: input.timeoutMs } : {}),
            ...(adapter.transport ? { transport: adapter.transport } : {}),
            ...(hasPortToken
              ? {
                  socketArgs: (port: number) =>
                    adapter.args.map((arg) => arg.replace(portToken, String(port))),
                }
              : {}),
          });
    const summary = this.initialSummary(
      input.threadId,
      adapter.id,
      programPath,
      input.cwd,
      input.parentThreadId,
    );
    const managed = this.createManaged({
      summary,
      host,
      cwd: input.cwd,
      ...(input.parentThreadId ? { parentThreadId: input.parentThreadId } : {}),
      ...(input.approveReverseRequest
        ? { approveReverseRequest: input.approveReverseRequest }
        : {}),
    });
    managed.signature = signature;
    managed.reuseEligible = !input.parentThreadId;
    managed.reuseSupported = reuseSupported;
    if (reuseCapability) {
      managed.reuseCacheKey = reuseCapability.cacheKey;
      managed.reuseVersionToken = reuseCapability.versionToken;
    }
    managed.launchPayload = launchPayload;
    this.sessions.set(input.threadId, managed);
    this.activeThreadId = input.threadId;
    managed.disposeReverseHandlers = this.installReverseHandlers(host, input.threadId);
    managed.disposeStateMachine = this.attachStateMachine(host, managed);
    this.notifyChange('sessionListChanged', managed);
    try {
      summary.state = 'configuring';
      const init = await host.request(
        'initialize',
        {
          clientID: 'yuna-ide',
          clientName: 'yuna-ide',
          adapterID: adapter.id,
          locale: 'zh-CN',
          linesStartAt1: true,
          columnsStartAt1: true,
          pathFormat: 'path',
          supportsRunInTerminalRequest: true,
          supportsStartDebuggingRequest: true,
          supportsMemoryReferences: true,
          supportsVariableType: true,
          supportsInvalidatedEvent: true,
        },
        { ...(input.signal ? { signal: input.signal } : {}) },
      );
      summary.capabilities = init.body ?? {};
      summary.needsConfigurationDone =
        summary.capabilities.supportsConfigurationDoneRequest === true;
      // info 同一轮初始断点按文件合帧：同文件仅发一次 setBreakpoints
      await Promise.all(
        mergeLaunchBreakpoints(input.breakpoints ?? [], pendingBreakpoints).map((breakpoint) =>
          this.setBreakpoint(
            breakpoint.file,
            breakpoint.line,
            breakpoint.condition,
            breakpoint.hitCondition,
            input.threadId,
          ),
        ),
      );
      if (input.functionBreakpoints && input.functionBreakpoints.length > 0) {
        await host.request('setFunctionBreakpoints', {
          breakpoints: input.functionBreakpoints.map((name) => ({ name })),
        });
      }
      // info 先订阅停止事件与发起 launch，再完成配置握手，避免适配器等待 configurationDone 造成死锁
      const initialStop = host.waitForEvent('stopped', 5000);
      const initialized = host.waitForEvent('initialized', 2000);
      const launchPromise = host.request(
        'launch',
        launchPayload,
        { ...(input.timeoutMs ? { timeoutMs: input.timeoutMs } : {}) },
      );
      launchPromise.catch(() => undefined);
      await initialized;
      if (summary.capabilities.supportsConfigurationDoneRequest === true) {
        await host.request('configurationDone');
      }
      summary.needsConfigurationDone = false;
      await launchPromise;
      const stopped = await initialStop;
      const managed = this.requireSession(input.threadId);
      if (stopped) {
        await this.captureStop(managed, stopped);
      } else {
        summary.state = 'running';
      }
      // info 初始断点全部应用成功：清空该线程待应用断点
      this.pendingBreakpoints.delete(input.threadId);
      return this.snapshot(managed);
    } catch (error) {
      this.disposeThread(input.threadId);
      // info 启动失败：回滚待应用断点，避免用户 gutter 断点丢失
      this.restorePendingBreakpoints(input.threadId, pendingBreakpoints);
      recordConnectionFailure({ surface: 'dap', error, stage: 'launch' });
      throw error;
    }
  }

  /** 探测适配器是否支持同一连接多轮 launch */
  private probeReuseCapability(input: {
    /** 适配器定义 */
    adapter: DapAdapterDefinition;
    /** 解析后的命令路径 */
    commandPath: string;
    /** 是否调用方自定义适配器 */
    custom: boolean;
  }): DapReuseProbeResult {
    return this.reuseCapabilities.probe({
      adapterId: input.adapter.id,
      commandPath: input.commandPath,
      custom: input.custom,
      ...(input.adapter.supportsConnectionReuse !== undefined
        ? { declared: input.adapter.supportsConnectionReuse }
        : {}),
    });
  }

  /** 等待上一轮断点队列落定（超时返回 false） */
  private awaitSettle(settle: Promise<void>): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), REUSE_SETTLE_WAIT_MS);
      timer.unref?.();
      const finish = (): void => {
        clearTimeout(timer);
        resolve(true);
      };
      settle.then(finish, finish);
    });
  }

  /** 复用池化会话：跳过 initialize，仅重建断点并完成 launch/配置握手 */
  private async reviveLaunch(context: {
    /** 池条目 */
    entry: DapPoolEntry<DapHostSession, DapPoolPayload>;
    /** 启动输入 */
    input: DapLaunchInput;
    /** 启动前待应用断点快照 */
    pendingBreakpoints: DapBreakpointItem[];
    /** 预置 launch 载荷 */
    launchPayload: Record<string, unknown>;
    /** 适配器标识 */
    adapterId: string;
    /** 调试目标 */
    programPath: string;
    /** 复用能力缓存键 */
    reuseCacheKey: string;
    /** 命令版本令牌 */
    reuseVersionToken: string;
  }): Promise<DapSessionSummary> {
    const { entry, input, pendingBreakpoints, launchPayload, adapterId, programPath } = context;
    const host = entry.host;
    // info 先等上一轮断点队列落定，超时说明宿主状态不明，回退全量启动
    const settled = await this.awaitSettle(entry.payload.settle);
    if (!settled) {
      throw new DapReuseTimeoutError('池化调试会话仍在处理上一轮请求');
    }
    if (!host.alive) {
      throw new Error('池化调试会话已结束');
    }
    // info 清空上一轮遗留事件，避免陈旧 stopped/initialized 干扰新一次启动
    for (const event of ['stopped', 'initialized', 'exited', 'terminated']) {
      host.clearEventBacklog(event);
    }
    const summary = this.initialSummary(input.threadId, adapterId, programPath, input.cwd);
    summary.state = 'configuring';
    summary.capabilities = entry.payload.capabilities;
    summary.needsConfigurationDone =
      summary.capabilities.supportsConfigurationDoneRequest === true;
    const managed = this.createManaged({
      summary,
      host,
      cwd: input.cwd,
      ...(input.approveReverseRequest
        ? { approveReverseRequest: input.approveReverseRequest }
        : {}),
    });
    managed.signature = entry.signature;
    managed.reuseEligible = true;
    managed.reuseSupported = true;
    managed.reuseCacheKey = context.reuseCacheKey;
    managed.reuseVersionToken = context.reuseVersionToken;
    managed.launchPayload = launchPayload;
    managed.poolEntry = entry;
    this.sessions.set(input.threadId, managed);
    this.activeThreadId = input.threadId;
    managed.disposeReverseHandlers = this.installReverseHandlers(host, input.threadId);
    managed.disposeStateMachine = this.attachStateMachine(host, managed);
    this.notifyChange('sessionListChanged', managed);
    try {
      // info 断点重建限时完成，超时回退全量启动，避免长时间卡在复用链路
      await withDapTimeout(
        this.rebuildReuseBreakpoints({
          host,
          managed,
          input,
          entry,
          pendingBreakpoints,
        }),
        REUSE_BREAKPOINT_TIMEOUT_MS,
        '复用调试会话断点重建超时',
      );
      const initialStop = host.waitForEvent('stopped', 5000);
      // info 复用会话已初始化过：适配器若再次发送 initialized 则即时消费，超时按已初始化继续
      const initialized = host.waitForEvent('initialized', REUSE_INITIALIZED_WAIT_MS);
      const launchPromise = host.request(
        'launch',
        launchPayload,
        { ...(input.timeoutMs ? { timeoutMs: input.timeoutMs } : {}) },
      );
      launchPromise.catch(() => undefined);
      await initialized;
      if (summary.capabilities.supportsConfigurationDoneRequest === true) {
        await host.request('configurationDone');
      }
      summary.needsConfigurationDone = false;
      await launchPromise;
      const stopped = await initialStop;
      if (stopped) {
        await this.captureStop(managed, stopped);
      } else {
        summary.state = 'running';
      }
      this.pendingBreakpoints.delete(input.threadId);
      return this.snapshot(managed);
    } catch (error) {
      // info 仅清理本次复用创建的会话，避免误伤同线程的新会话
      this.disposeSessionIfMatches(input.threadId, managed);
      throw error;
    }
  }

  /** 重建复用会话的断点（清空上一轮残留后按本轮期望重新下发） */
  private async rebuildReuseBreakpoints(input: {
    /** 宿主 */
    host: DapHostSession;
    /** 托管会话 */
    managed: ManagedSession;
    /** 启动输入 */
    input: DapLaunchInput;
    /** 池条目 */
    entry: DapPoolEntry<DapHostSession, DapPoolPayload>;
    /** 启动前待应用断点快照 */
    pendingBreakpoints: DapBreakpointItem[];
  }): Promise<void> {
    const { host, managed, entry } = input;
    const desired = mergeLaunchBreakpoints(input.input.breakpoints ?? [], input.pendingBreakpoints);
    const desiredFiles = new Set(
      desired.map((breakpoint) => path.resolve(input.input.cwd, breakpoint.file)),
    );
    // info 上一轮存在但本轮不再需要的源断点必须显式清空，避免适配器残留
    for (const file of entry.payload.sourceFiles) {
      if (desiredFiles.has(file)) {
        continue;
      }
      await host.request('setBreakpoints', {
        source: { path: file, name: path.basename(file) },
        breakpoints: [],
      });
    }
    if (
      entry.payload.functionBreakpoints.length > 0 &&
      managed.summary.capabilities.supportsFunctionBreakpoints === true
    ) {
      await host.request('setFunctionBreakpoints', { breakpoints: [] });
    }
    if (
      entry.payload.instructionBreakpoints.length > 0 &&
      managed.summary.capabilities.supportsInstructionBreakpoints === true
    ) {
      await host.request('setInstructionBreakpoints', { breakpoints: [] });
    }
    if (
      entry.payload.dataBreakpoints.length > 0 &&
      managed.summary.capabilities.supportsDataBreakpoints === true
    ) {
      await host.request('setDataBreakpoints', { breakpoints: [] });
    }
    await Promise.all(
      desired.map((breakpoint) =>
        this.setBreakpoint(
          breakpoint.file,
          breakpoint.line,
          breakpoint.condition,
          breakpoint.hitCondition,
          input.input.threadId,
        ),
      ),
    );
    if (input.input.functionBreakpoints && input.input.functionBreakpoints.length > 0) {
      await host.request('setFunctionBreakpoints', {
        breakpoints: input.input.functionBreakpoints.map((name) => ({ name })),
      });
    }
  }

  /** 附加调试 */
  async attach(input: DapAttachInput): Promise<DapSessionSummary> {
    // info 进程边界审批：附加同样会拉起适配器进程，必须经用户确认
    if (input.processApproved !== true) {
      throw new Error('DAP 附加需要用户审批');
    }
    this.ensureCleanupTimer();
    if (!input.parentThreadId) {
      this.ensureLaunchSlot();
    }
    const configs = loadDapAdapterConfigs(input.cwd);
    const selection = await selectAttachAdapter({
      cwd: input.cwd,
      ...(input.adapter ? { adapterId: input.adapter } : {}),
      ...(input.port !== undefined ? { port: input.port } : {}),
      ...(input.host !== undefined ? { host: input.host } : {}),
      ...(input.pid !== undefined ? { pid: input.pid } : {}),
      configs,
    });
    if (selection.kind === 'none') {
      throw new Error('未找到可用的附加适配器，请显式指定 adapter 或在 dap.json 中配置');
    }
    if (selection.kind === 'unavailable') {
      throw new Error(`调试适配器不可用：${selection.adapter.command}（请先安装 ${selection.adapter.id}）`);
    }
    const adapter = selection.adapter;
    const commandPath = selection.commandPath;
    const portToken = '${port}';
    const hasPortToken = adapter.args.some((arg) => arg.includes(portToken));
    const args = hasPortToken
      ? adapter.args.filter((arg) => !arg.includes(portToken))
      : adapter.args;
    this.disposeThread(input.threadId);
    // info 回连模式：宿主监听随机端口，适配器以 --client-addr 拨回
    const host =
      adapter.transport === 'reverse'
        ? await startDapSocketSession({
            command: commandPath,
            args,
            cwd: input.cwd,
            ...(input.timeoutMs ? { timeoutMs: input.timeoutMs } : {}),
          })
        : await startDapSession({
            command: commandPath,
            args,
            program: '',
            cwd: input.cwd,
            autoHandshake: false,
            ...(input.timeoutMs ? { timeoutMs: input.timeoutMs } : {}),
            ...(adapter.transport ? { transport: adapter.transport } : {}),
            ...(hasPortToken
              ? {
                  socketArgs: (port: number) =>
                    adapter.args.map((arg) => arg.replace(portToken, String(port))),
                }
              : {}),
          });
    const summary = this.initialSummary(
      input.threadId,
      adapter.id,
      `${input.host ?? '127.0.0.1'}:${input.port ?? input.pid ?? 0}`,
      input.cwd,
      input.parentThreadId,
    );
    const managed = this.createManaged({
      summary,
      host,
      cwd: input.cwd,
      ...(input.parentThreadId ? { parentThreadId: input.parentThreadId } : {}),
      ...(input.approveReverseRequest
        ? { approveReverseRequest: input.approveReverseRequest }
        : {}),
    });
    this.sessions.set(input.threadId, managed);
    this.activeThreadId = input.threadId;
    managed.disposeReverseHandlers = this.installReverseHandlers(host, input.threadId);
    managed.disposeStateMachine = this.attachStateMachine(host, managed);
    this.notifyChange('sessionListChanged', managed);
    try {
      summary.state = 'configuring';
      const init = await host.request('initialize', {
        clientID: 'yuna-ide',
        clientName: 'yuna-ide',
        adapterID: adapter.id,
        locale: 'zh-CN',
        linesStartAt1: true,
        columnsStartAt1: true,
        pathFormat: 'path',
        supportsRunInTerminalRequest: true,
        supportsStartDebuggingRequest: true,
        supportsMemoryReferences: true,
        supportsVariableType: true,
        supportsInvalidatedEvent: true,
      });
      summary.capabilities = init.body ?? {};
      summary.needsConfigurationDone =
        summary.capabilities.supportsConfigurationDoneRequest === true;
      const initialStop = host.waitForEvent('stopped', 5000);
      const initialized = host.waitForEvent('initialized', 1000);
      if (adapter.attachDefaults?.skipAttachRequest !== true) {
        const attachPromise = host.request(
          'attach',
          {
            ...(adapter.attachDefaults ?? {}),
            ...(input.attachArgs ?? {}),
            cwd: input.cwd,
            ...(input.pid !== undefined ? { pid: input.pid, processId: input.pid } : {}),
            ...(input.port !== undefined ? { port: input.port } : {}),
            ...(input.host ? { host: input.host } : {}),
          },
          { ...(input.timeoutMs ? { timeoutMs: input.timeoutMs } : {}) },
        );
        attachPromise.catch(() => undefined);
        await initialized;
        if (summary.capabilities.supportsConfigurationDoneRequest === true) {
          await host.request('configurationDone');
        }
        summary.needsConfigurationDone = false;
        await attachPromise;
      } else {
        await initialized;
        if (summary.capabilities.supportsConfigurationDoneRequest === true) {
          await host.request('configurationDone');
        }
        summary.needsConfigurationDone = false;
      }
      const stopped = await initialStop;
      const managed = this.requireSession(input.threadId);
      if (stopped) {
        await this.captureStop(managed, stopped);
      } else {
        summary.state = 'running';
      }
      return this.snapshot(managed);
    } catch (error) {
      this.disposeThread(input.threadId);
      recordConnectionFailure({ surface: 'dap', error, stage: 'attach' });
      throw error;
    }
  }

  /** 设置源断点（同文件同位置覆盖，保留其它行；无会话时写入待应用表） */
  async setBreakpoint(
    file: string,
    line: number,
    condition?: string,
    hitCondition?: string,
    threadId?: string,
  ): Promise<Record<string, unknown> | undefined> {
    if (!this.resolveSession(threadId)) {
      return this.setPendingBreakpoint(threadId ?? '', file, line, condition, hitCondition);
    }
    const managed = this.requireSession(threadId);
    const absolute = path.resolve(managed.cwd, file);
    // info 先在会话断点表内合并目标状态，再由合帧器按文件统一下发
    const current = (managed.sourceBreakpoints.get(absolute) ?? []).filter(
      (entry) => entry.line !== line,
    );
    current.push({
      file: absolute,
      line,
      ...(condition ? { condition } : {}),
      ...(hitCondition ? { hitCondition } : {}),
    });
    current.sort((left, right) => left.line - right.line);
    managed.sourceBreakpoints.set(absolute, current);
    return this.stageSourceSync(managed, absolute);
  }

  /** 移除源断点（保留其它行；无会话时从待应用表移除） */
  async removeBreakpoint(file: string, line: number, threadId?: string): Promise<void> {
    if (!this.resolveSession(threadId)) {
      this.removePendingBreakpoint(threadId ?? '', file, line);
      return;
    }
    const managed = this.requireSession(threadId);
    const absolute = path.resolve(managed.cwd, file);
    const current = (managed.sourceBreakpoints.get(absolute) ?? []).filter(
      (entry) => entry.line !== line,
    );
    if (current.length === 0) {
      managed.sourceBreakpoints.delete(absolute);
    } else {
      managed.sourceBreakpoints.set(absolute, current);
    }
    await this.stageSourceSync(managed, absolute);
  }

  /** 列出会话源码断点（file 缺省返回全部；threadId 缺省聚合全部会话） */
  listSourceBreakpoints(threadId?: string, file?: string): DapBreakpointItem[] {
    const targets =
      threadId !== undefined
        ? [this.sessions.get(threadId)].filter(
            (managed): managed is ManagedSession => managed !== undefined,
          )
        : [...this.sessions.values()];
    const expected = file ? normalizeBreakpointFile(file) : undefined;
    const items: DapBreakpointItem[] = [];
    for (const managed of targets) {
      for (const [absolute, entries] of managed.sourceBreakpoints) {
        if (expected && normalizeBreakpointFile(absolute) !== expected) {
          continue;
        }
        for (const entry of entries) {
          items.push(toBreakpointItem(absolute, entry));
        }
      }
    }
    return sortBreakpointItems(items);
  }

  /** 列出待应用断点（未启动会话的 gutter 断点；file 缺省返回全部） */
  listPendingBreakpoints(threadId: string, file?: string): DapBreakpointItem[] {
    const table = this.pendingBreakpoints.get(threadId);
    if (!table) {
      return [];
    }
    const expected = file ? normalizeBreakpointFile(file) : undefined;
    const items: DapBreakpointItem[] = [];
    for (const [absolute, entries] of table) {
      if (expected && normalizeBreakpointFile(absolute) !== expected) {
        continue;
      }
      for (const entry of entries) {
        items.push(toBreakpointItem(absolute, entry));
      }
    }
    return sortBreakpointItems(items);
  }

  /** 写入待应用断点（同文件同位置覆盖），并通知断点变更 */
  private setPendingBreakpoint(
    threadId: string,
    file: string,
    line: number,
    condition?: string,
    hitCondition?: string,
  ): Record<string, unknown> {
    const absolute = path.isAbsolute(file) ? path.normalize(file) : path.resolve(file);
    const table = this.pendingBreakpoints.get(threadId) ?? new Map<string, DapSourceBreakpointInput[]>();
    const current = (table.get(absolute) ?? []).filter((entry) => entry.line !== line);
    const entry: DapSourceBreakpointInput = {
      file: absolute,
      line,
      ...(condition ? { condition } : {}),
      ...(hitCondition ? { hitCondition } : {}),
    };
    current.push(entry);
    current.sort((left, right) => left.line - right.line);
    table.set(absolute, current);
    this.pendingBreakpoints.set(threadId, table);
    this.notifyBreakpointsChanged(threadId);
    return { breakpoints: [toBreakpointItem(absolute, entry)], pending: true };
  }

  /** 移除待应用断点（文件无剩余行时移除文件键），并通知断点变更 */
  private removePendingBreakpoint(threadId: string, file: string, line: number): void {
    const table = this.pendingBreakpoints.get(threadId);
    if (!table) {
      return;
    }
    const absolute = path.isAbsolute(file) ? path.normalize(file) : path.resolve(file);
    const current = (table.get(absolute) ?? []).filter((entry) => entry.line !== line);
    if (current.length === 0) {
      table.delete(absolute);
    } else {
      table.set(absolute, current);
    }
    if (table.size === 0) {
      this.pendingBreakpoints.delete(threadId);
    }
    this.notifyBreakpointsChanged(threadId);
  }

  /** 回滚待应用断点（启动失败时恢复用户 gutter 断点） */
  private restorePendingBreakpoints(
    threadId: string,
    items: readonly DapBreakpointItem[],
  ): void {
    if (items.length === 0) {
      return;
    }
    const table = new Map<string, DapSourceBreakpointInput[]>();
    for (const item of items) {
      const absolute = path.isAbsolute(item.file) ? path.normalize(item.file) : path.resolve(item.file);
      const entries = table.get(absolute) ?? [];
      entries.push({
        file: absolute,
        line: item.line,
        ...(item.condition ? { condition: item.condition } : {}),
        ...(item.hitCondition ? { hitCondition: item.hitCondition } : {}),
      });
      table.set(absolute, entries);
    }
    this.pendingBreakpoints.set(threadId, table);
  }

  /** 设置函数断点（同名覆盖） */
  async setFunctionBreakpoint(name: string, condition?: string, threadId?: string) {
    const managed = this.requireSession(threadId);
    return this.enqueueBreakpoint(managed, async () => {
      managed.functionBreakpoints.set(name, { ...(condition ? { condition } : {}) });
      return this.syncFunctionBreakpoints(managed);
    });
  }

  /** 移除函数断点（保留其它函数） */
  async removeFunctionBreakpoint(name: string, threadId?: string) {
    const managed = this.requireSession(threadId);
    return this.enqueueBreakpoint(managed, async () => {
      managed.functionBreakpoints.delete(name);
      return this.syncFunctionBreakpoints(managed);
    });
  }

  /** 设置指令断点（同引用同偏移覆盖） */
  async setInstructionBreakpoint(
    reference: string,
    offset = 0,
    condition?: string,
    hitCondition?: string,
    threadId?: string,
  ) {
    const managed = this.requireSession(threadId);
    return this.enqueueBreakpoint(managed, async () => {
      const key = `${reference}\u0000${offset}`;
      managed.instructionBreakpoints.set(key, {
        reference,
        offset,
        ...(condition ? { condition } : {}),
        ...(hitCondition ? { hitCondition } : {}),
      });
      return this.syncInstructionBreakpoints(managed);
    });
  }

  /** 移除指令断点（同引用同偏移） */
  async removeInstructionBreakpoint(reference: string, offset = 0, threadId?: string) {
    const managed = this.requireSession(threadId);
    return this.enqueueBreakpoint(managed, async () => {
      managed.instructionBreakpoints.delete(`${reference}\u0000${offset}`);
      return this.syncInstructionBreakpoints(managed);
    });
  }

  /** 数据断点信息 */
  async dataBreakpointInfo(name: string, frameId?: number, threadId?: string) {
    const managed = this.requireSession(threadId);
    this.requireCapability(managed, 'supportsDataBreakpoints', '数据断点');
    const response = await managed.host.request('dataBreakpointInfo', {
      name,
      ...(frameId !== undefined ? { frameId } : {}),
    });
    return response.body;
  }

  /** 设置数据断点（同 dataId 覆盖） */
  async setDataBreakpoint(
    dataId: string,
    accessType: string,
    condition?: string,
    hitCondition?: string,
    threadId?: string,
  ) {
    const managed = this.requireSession(threadId);
    return this.enqueueBreakpoint(managed, async () => {
      managed.dataBreakpoints.set(dataId, {
        dataId,
        accessType,
        ...(condition ? { condition } : {}),
        ...(hitCondition ? { hitCondition } : {}),
      });
      return this.syncDataBreakpoints(managed);
    });
  }

  /** 移除数据断点（同 dataId） */
  async removeDataBreakpoint(dataId: string, threadId?: string) {
    const managed = this.requireSession(threadId);
    return this.enqueueBreakpoint(managed, async () => {
      managed.dataBreakpoints.delete(dataId);
      return this.syncDataBreakpoints(managed);
    });
  }

  /** 收集会话树（父 + 全部子会话） */
  private collectSessionTree(managed: ManagedSession): ManagedSession[] {
    const result: ManagedSession[] = [managed];
    for (const childId of managed.children) {
      const child = this.sessions.get(childId);
      if (child) {
        result.push(...this.collectSessionTree(child));
      }
    }
    return result;
  }

  /** 登记源断点同步等待者并排程合帧下发 */
  private stageSourceSync(
    managed: ManagedSession,
    absolute: string,
  ): Promise<Record<string, unknown> | undefined> {
    const deferred = new Promise<Record<string, unknown> | undefined>((resolve, reject) => {
      const waiters = managed.sourceSyncWaiters.get(absolute) ?? [];
      waiters.push({ resolve, reject });
      managed.sourceSyncWaiters.set(absolute, waiters);
    });
    managed.sourceSyncDirty.add(absolute);
    this.scheduleSourceSync(managed);
    return deferred;
  }

  /** 在微任务内排程一次源码断点合帧（同轮多次变更合并） */
  private scheduleSourceSync(managed: ManagedSession): void {
    if (managed.sourceSyncScheduled) {
      return;
    }
    managed.sourceSyncScheduled = true;
    queueMicrotask(() => {
      managed.sourceSyncScheduled = false;
      // info 单文件错误已回送给等待者，这里仅兜底避免后台任务产生未处理拒绝
      void this.enqueueBreakpoint(managed, () => this.flushSourceSync(managed)).catch(
        () => undefined,
      );
    });
  }

  /** 按文件顺序串行下发 dirty 源断点，直至本轮全部落定 */
  private async flushSourceSync(managed: ManagedSession): Promise<void> {
    while (managed.sourceSyncDirty.size > 0) {
      const files = [...managed.sourceSyncDirty];
      managed.sourceSyncDirty.clear();
      for (const absolute of files) {
        const waiters = managed.sourceSyncWaiters.get(absolute) ?? [];
        managed.sourceSyncWaiters.delete(absolute);
        const current = [...(managed.sourceBreakpoints.get(absolute) ?? [])];
        try {
          const body = await this.syncSourceBreakpoints(managed, absolute, current);
          for (const waiter of waiters) {
            waiter.resolve(body);
          }
        } catch (error) {
          const reason = error instanceof Error ? error : new Error(String(error));
          for (const waiter of waiters) {
            waiter.reject(reason);
          }
        }
      }
    }
  }

  /** 同步源断点到会话树（主会话保留同步期间的新编辑，仅回写确认状态） */
  private async syncSourceBreakpoints(
    managed: ManagedSession,
    absolute: string,
    current: readonly DapSourceBreakpointInput[],
  ): Promise<Record<string, unknown> | undefined> {
    let primary: Record<string, unknown> | undefined;
    for (const target of this.collectSessionTree(managed)) {
      try {
        const response = await target.host.request('setBreakpoints', {
          source: { path: absolute, name: path.basename(absolute) },
          breakpoints: current.map((entry) => ({
            line: entry.line,
            ...(entry.condition ? { condition: entry.condition } : {}),
            ...(entry.hitCondition ? { hitCondition: entry.hitCondition } : {}),
          })),
        });
        const responseBreakpoints = Array.isArray(response.body?.breakpoints)
          ? (response.body?.breakpoints as Array<Record<string, unknown>>)
          : [];
        if (target === managed) {
          primary = response.body;
          // info 主会话以请求返回时刻的最新编辑为准，仅按本次下发顺序回写确认状态
          const sentIndex = new Map(current.map((entry, index) => [entry.line, index]));
          const latest = managed.sourceBreakpoints.get(absolute) ?? [];
          if (latest.length === 0) {
            managed.sourceBreakpoints.delete(absolute);
          } else {
            managed.sourceBreakpoints.set(
              absolute,
              latest.map((entry) => {
                const index = sentIndex.get(entry.line);
                return this.withAdapterResult(
                  entry,
                  index !== undefined ? responseBreakpoints[index] : undefined,
                );
              }),
            );
          }
        } else if (current.length === 0) {
          target.sourceBreakpoints.delete(absolute);
        } else {
          target.sourceBreakpoints.set(
            absolute,
            current.map((entry, index) => this.withAdapterResult(entry, responseBreakpoints[index])),
          );
        }
      } catch (error) {
        if (target === managed) {
          throw error;
        }
      }
    }
    // info 验证结果已回写会话断点表：通知渲染层拉取最新列表
    this.notifyBreakpointsChanged(managed.summary.threadId, managed);
    return primary;
  }

  /** 合并适配器确认结果到断点条目 */
  private withAdapterResult(
    entry: DapSourceBreakpointInput,
    adapterBreakpoint: Record<string, unknown> | undefined,
  ): DapSourceBreakpointInput {
    return {
      ...entry,
      verified: adapterBreakpoint?.verified === true,
      ...(typeof adapterBreakpoint?.message === 'string'
        ? { message: adapterBreakpoint.message }
        : {}),
    };
  }

  /** 同步函数断点到会话树 */
  private async syncFunctionBreakpoints(managed: ManagedSession) {
    this.requireCapability(managed, 'supportsFunctionBreakpoints', '函数断点');
    const current = [...managed.functionBreakpoints.entries()].sort(([left], [right]) =>
      left.localeCompare(right),
    );
    let primary: Record<string, unknown> | undefined;
    for (const target of this.collectSessionTree(managed)) {
      try {
        target.functionBreakpoints = new Map(managed.functionBreakpoints);
        const response = await target.host.request('setFunctionBreakpoints', {
          breakpoints: current.map(([name, value]) => ({
            name,
            ...(value.condition ? { condition: value.condition } : {}),
          })),
        });
        if (target === managed) {
          primary = response.body;
        }
      } catch (error) {
        if (target === managed) {
          throw error;
        }
      }
    }
    return primary;
  }

  /** 同步指令断点到会话树 */
  private async syncInstructionBreakpoints(managed: ManagedSession) {
    this.requireCapability(managed, 'supportsInstructionBreakpoints', '指令断点');
    const current = [...managed.instructionBreakpoints.values()].sort((left, right) =>
      left.reference.localeCompare(right.reference) || left.offset - right.offset,
    );
    let primary: Record<string, unknown> | undefined;
    for (const target of this.collectSessionTree(managed)) {
      try {
        target.instructionBreakpoints = new Map(managed.instructionBreakpoints);
        const response = await target.host.request('setInstructionBreakpoints', {
          breakpoints: current.map((entry) => ({
            instructionReference: entry.reference,
            offset: entry.offset,
            ...(entry.condition ? { condition: entry.condition } : {}),
            ...(entry.hitCondition ? { hitCondition: entry.hitCondition } : {}),
          })),
        });
        if (target === managed) {
          primary = response.body;
        }
      } catch (error) {
        if (target === managed) {
          throw error;
        }
      }
    }
    return primary;
  }

  /** 同步数据断点到会话树 */
  private async syncDataBreakpoints(managed: ManagedSession) {
    this.requireCapability(managed, 'supportsDataBreakpoints', '数据断点');
    const current = [...managed.dataBreakpoints.values()];
    let primary: Record<string, unknown> | undefined;
    for (const target of this.collectSessionTree(managed)) {
      try {
        target.dataBreakpoints = new Map(managed.dataBreakpoints);
        const response = await target.host.request('setDataBreakpoints', {
          breakpoints: current.map((entry) => ({
            dataId: entry.dataId,
            accessType: entry.accessType,
            ...(entry.condition ? { condition: entry.condition } : {}),
            ...(entry.hitCondition ? { hitCondition: entry.hitCondition } : {}),
          })),
        });
        if (target === managed) {
          primary = response.body;
        }
      } catch (error) {
        if (target === managed) {
          throw error;
        }
      }
    }
    return primary;
  }

  /** 反汇编 */
  async disassemble(
    memoryReference: string,
    offset = 0,
    count = 40,
    threadId?: string,
    options?: { resolveSymbols?: boolean; allowPartial?: boolean },
  ) {
    const managed = this.requireSession(threadId);
    this.requireCapability(managed, 'supportsDisassembleRequest', '反汇编');
    const response = await managed.host.request('disassemble', {
      memoryReference,
      offset,
      instructionCount: count,
      ...(options?.resolveSymbols !== undefined
        ? { resolveSymbols: options.resolveSymbols }
        : {}),
      ...(options?.allowPartial !== undefined ? { allowPartial: options.allowPartial } : {}),
    });
    return response.body;
  }

  /** 读内存（返回 base64） */
  async readMemory(memoryReference: string, count = 64, threadId?: string) {
    const managed = this.requireSession(threadId);
    this.requireCapability(managed, 'supportsReadMemoryRequest', '读取内存');
    const response = await managed.host.request('readMemory', { memoryReference, count });
    return response.body;
  }

  /** 写内存（base64 载荷） */
  async writeMemory(
    memoryReference: string,
    data: string,
    offset = 0,
    threadId?: string,
  ) {
    const managed = this.requireSession(threadId);
    this.requireCapability(managed, 'supportsWriteMemoryRequest', '写入内存');
    const response = await managed.host.request('writeMemory', {
      memoryReference,
      data,
      offset,
    });
    return response.body;
  }

  /** 模块列表 */
  async modules(startModule = 0, moduleCount = 100, threadId?: string) {
    const managed = this.requireSession(threadId);
    this.requireCapability(managed, 'supportsModulesRequest', '模块列表');
    const response = await managed.host.request('modules', { startModule, moduleCount });
    return response.body;
  }

  /** 已加载源文件 */
  async loadedSources(threadId?: string) {
    const managed = this.requireSession(threadId);
    this.requireCapability(managed, 'supportsLoadedSourcesRequest', '已加载源文件');
    const response = await managed.host.request('loadedSources');
    return response.body;
  }

  /** 自定义请求 */
  async customRequest(command: string, args?: Record<string, unknown>, threadId?: string) {
    const managed = this.requireSession(threadId);
    const response = await managed.host.request(command, args);
    return response.body;
  }

  /** 继续执行 */
  continue(threadId?: string, timeoutMs = 30_000): Promise<DapContinueOutcome> {
    return this.runAndAwaitStop('continue', threadId, timeoutMs);
  }

  /** 暂停 */
  async pause(threadId?: string): Promise<DapSessionSummary> {
    const managed = this.requireSession(threadId);
    if (managed.summary.state === 'stopped') {
      return this.snapshot(managed);
    }
    const dapThreadId = managed.summary.dapThreadId ?? 1;
    // info 先清陈旧停止事件，再注册等待，避免旧 stopped 误判
    managed.host.clearEventBacklog('stopped');
    const stopped = managed.host.waitForEvent('stopped', DEFAULT_STOP_WAIT_MS);
    await managed.host.request('pause', { threadId: dapThreadId });
    const event = await stopped;
    if (event) {
      await this.captureStop(managed, event);
    } else {
      managed.summary.state = 'running';
    }
    return this.snapshot(managed);
  }

  /** 单步跳过 */
  stepOver(threadId?: string, timeoutMs = 30_000): Promise<DapContinueOutcome> {
    return this.runAndAwaitStop('next', threadId, timeoutMs);
  }

  /** 单步进入 */
  stepIn(threadId?: string, timeoutMs = 30_000): Promise<DapContinueOutcome> {
    return this.runAndAwaitStop('stepIn', threadId, timeoutMs);
  }

  /** 单步跳出 */
  stepOut(threadId?: string, timeoutMs = 30_000): Promise<DapContinueOutcome> {
    return this.runAndAwaitStop('stepOut', threadId, timeoutMs);
  }

  /** 线程列表 */
  async threads(threadId?: string) {
    const managed = this.requireSession(threadId);
    const response = await managed.host.request('threads');
    return response.body;
  }

  /** 调用栈 */
  async stackTrace(
    dapThreadId = 1,
    startFrame = 0,
    levels = 20,
    threadId?: string,
  ) {
    const managed = this.requireSession(threadId);
    const response = await managed.host.request('stackTrace', {
      threadId: dapThreadId,
      startFrame,
      levels,
    });
    return response.body;
  }

  /** 作用域 */
  async scopes(frameId: number, threadId?: string) {
    const managed = this.requireSession(threadId);
    const response = await managed.host.request('scopes', { frameId });
    return response.body;
  }

  /** 变量 */
  async variables(variableReference: number, threadId?: string) {
    const managed = this.requireSession(threadId);
    const response = await managed.host.request('variables', { variablesReference: variableReference });
    return response.body;
  }

  /** 求值 */
  async evaluate(
    expression: string,
    frameId?: number,
    context = 'repl',
    threadId?: string,
  ) {
    const managed = this.requireSession(threadId);
    const response = await managed.host.request('evaluate', {
      expression,
      context,
      ...(frameId !== undefined ? { frameId } : {}),
    });
    return response.body;
  }

  /** 变量树（栈帧 → 作用域 → 变量逐层展开，缺省取当前停止帧） */
  async variableTree(frameId?: number, maxDepth = 3, threadId?: string) {
    const managed = this.requireSession(threadId);
    const resolvedFrameId = frameId ?? managed.summary.frameId;
    if (resolvedFrameId === undefined) {
      throw new Error('当前无停止栈帧，请显式提供 frameId');
    }
    return fetchDapVariableTree(managed.host, resolvedFrameId, { maxDepth });
  }

  /** 适配器输出 */
  getOutput(threadId?: string): { text: string; truncated: boolean } {
    return this.resolveSession(threadId)?.host.output() ?? { text: '', truncated: false };
  }

  /** 终止会话 */
  async terminate(threadId?: string): Promise<void> {
    const managed = this.resolveSession(threadId);
    if (!managed) {
      return;
    }
    try {
      await managed.host.request('terminate', {}, { timeoutMs: 5000 });
    } catch {
      // info 适配器可能已退出
    }
    try {
      await managed.host.request('disconnect', { terminateDebuggee: true }, { timeoutMs: 3000 });
    } catch {
      // info 忽略断开失败
    }
    this.disposeThread(managed.summary.threadId);
  }

  /** 清理空闲会话 */
  cleanupIdleSessions(now = Date.now(), maxIdleMs = 10 * 60 * 1000): number {
    let closed = 0;
    for (const [threadId, managed] of [...this.sessions.entries()]) {
      const lastUsed = Date.parse(managed.summary.lastUsedAt);
      if (Number.isFinite(lastUsed) && now - lastUsed >= maxIdleMs) {
        this.disposeThread(threadId);
        closed += 1;
      }
    }
    return closed;
  }

  /** 清理空闲复用池（崩溃宿主 + 超时条目），返回回收数 */
  cleanupIdlePool(now = Date.now()): number {
    return this.idlePool.sweep(now);
  }

  /** 当前无租约的空闲复用池条目数（观测/测试用） */
  getIdleSessionCount(): number {
    return this.idlePool.idleSize();
  }

  /** 空闲清理定时器是否已排程（观测/soak 用） */
  isIdleCleanupScheduled(): boolean {
    return this.cleanupTimer !== undefined;
  }

  /** 读取复用可观测快照（含池与能力缓存规模） */
  getReuseSnapshot(): DapReuseManagerSnapshot {
    return {
      ...this.reuseObservability.snapshot(),
      idleSessions: this.idlePool.idleSize(),
      capabilityCacheEntries: this.reuseCapabilities.size(),
      policy: { ...this.reusePolicy },
    };
  }

  /**
   * 解析工作区复用策略并同步能力缓存容量/存活时长。
   * @param cwd 工作目录
   * @returns 当前生效策略
   */
  private resolveReusePolicy(cwd: string): DapReusePolicy {
    let policy: DapReusePolicy;
    try {
      policy = loadDapReusePolicy({
        cwd,
        ...(this.reusePolicyOverrides ? { overrides: this.reusePolicyOverrides } : {}),
      });
    } catch {
      // info 策略读取失败时退回默认值 + 程序化覆盖，避免阻断启动
      policy = { ...DAP_REUSE_DEFAULT_POLICY, ...(this.reusePolicyOverrides ?? {}) };
    }
    this.reuseCapabilities.configure({
      maxEntries: policy.capabilityCacheMax,
      ttlMs: policy.capabilityCacheTtlMs,
    });
    this.reusePolicy = policy;
    return policy;
  }

  /**
   * 承接空闲池条目回收事件，仅统计 TTL/崩溃/退出清理。
   * @param event 回收事件
   */
  private handlePoolDiscard(event: DapPoolDiscardEvent<DapHostSession, DapPoolPayload>): void {
    if (event.reason === 'ttl' || event.reason === 'crash' || event.reason === 'shutdown') {
      this.reuseObservability.recordCleanup(event.reason);
    }
  }

  /** 确保同一时间只有一个根调试会话 */
  private ensureLaunchSlot(): void {
    for (const [threadId, managed] of [...this.sessions.entries()]) {
      if (managed.summary.state === 'terminated' || !managed.host.alive) {
        // info 结束后会话优先入池复用，必要时再硬清理
        this.retireThread(threadId);
      }
    }
    const root = [...this.sessions.values()].find((managed) => !managed.parentThreadId);
    if (root) {
      throw new Error(`调试会话 ${root.summary.id} 仍活跃，请先终止后再启动新会话`);
    }
  }

  /** 确保空闲清理定时器已启动（不阻止进程退出） */
  private ensureCleanupTimer(): void {
    if (this.cleanupTimer) {
      return;
    }
    this.cleanupTimer = setInterval(() => {
      this.cleanupIdleSessions();
    }, 30_000);
    this.cleanupTimer.unref?.();
  }

  /** 终止全部会话 */
  async terminateAll(): Promise<void> {
    for (const threadId of [...this.sessions.keys()]) {
      await this.terminate(threadId);
    }
    // info 应用退出/测试清理时连同空闲复用池一并释放
    this.idlePool.disposeAll();
    // info 全部会话结束后停止空闲清理定时器，避免残留未清理的周期句柄
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = undefined;
    }
  }

  /** 清理线程会话（级联子会话；同时清空该线程待应用断点） */
  disposeThread(threadId: string): void {
    this.pendingBreakpoints.delete(threadId);
    const managed = this.sessions.get(threadId);
    if (!managed) {
      return;
    }
    // info 清理退出宽限定时器，避免重复触发
    if (managed.exitGraceTimer) {
      clearTimeout(managed.exitGraceTimer);
      managed.exitGraceTimer = undefined;
    }
    // info 拒绝尚未落定的断点同步等待者，避免调用方悬挂
    for (const waiters of managed.sourceSyncWaiters.values()) {
      for (const waiter of waiters) {
        waiter.reject(new Error('调试会话已关闭'));
      }
    }
    managed.sourceSyncWaiters.clear();
    managed.sourceSyncDirty.clear();
    for (const child of [...managed.children]) {
      this.disposeThread(child);
    }
    managed.summary.state = 'terminated';
    this.notifyChange('terminated', managed);
    this.detachSessionListeners(managed);
    managed.disposeOutput?.();
    managed.disposeOutput = undefined;
    // info 来自复用池的会话按条目统一回收宿主，避免重复释放
    if (managed.poolEntry) {
      this.idlePool.discard(managed.poolEntry, 'session-dispose');
      managed.poolEntry = undefined;
    }
    managed.host.dispose();
    this.sessions.delete(threadId);
    if (managed.parentThreadId) {
      this.sessions.get(managed.parentThreadId)?.children.delete(threadId);
    }
    this.refreshActiveThread(threadId);
  }

  /** 仅当线程仍归该会话所有时清理，避免误伤同线程的新会话 */
  private disposeSessionIfMatches(threadId: string, managed: ManagedSession): void {
    if (this.sessions.get(threadId) !== managed) {
      return;
    }
    this.disposeThread(threadId);
  }

  /** 结束会话：可复用时入池，否则硬清理 */
  private retireThread(threadId: string): void {
    const managed = this.sessions.get(threadId);
    if (!managed) {
      return;
    }
    const canReuse =
      managed.reuseEligible === true &&
      managed.reuseSupported === true &&
      managed.host.alive &&
      managed.signature !== undefined &&
      managed.launchPayload !== undefined;
    if (!canReuse) {
      this.disposeThread(threadId);
      return;
    }
    this.parkThread(managed);
  }

  /** 将已结束会话放入空闲池，同时保留断点供下次复用重建 */
  private parkThread(managed: ManagedSession): void {
    const threadId = managed.summary.threadId;
    if (managed.exitGraceTimer) {
      clearTimeout(managed.exitGraceTimer);
      managed.exitGraceTimer = undefined;
    }
    for (const waiters of managed.sourceSyncWaiters.values()) {
      for (const waiter of waiters) {
        waiter.reject(new Error('调试会话已关闭'));
      }
    }
    managed.sourceSyncWaiters.clear();
    managed.sourceSyncDirty.clear();
    for (const child of [...managed.children]) {
      this.disposeThread(child);
    }
    // info 自然结束后断点转回待应用表，下次启动按配置变化重建
    this.stashSessionBreakpoints(managed);
    managed.summary.state = 'terminated';
    this.notifyChange('terminated', managed);
    this.detachSessionListeners(managed);
    managed.disposeOutput?.();
    managed.disposeOutput = undefined;
    this.sessions.delete(threadId);
    if (managed.parentThreadId) {
      this.sessions.get(managed.parentThreadId)?.children.delete(threadId);
    }
    this.refreshActiveThread(threadId);
    const sourceFiles = [...managed.sourceBreakpoints.keys()];
    const functionBreakpoints = [...managed.functionBreakpoints.keys()];
    const instructionBreakpoints = [...managed.instructionBreakpoints.values()];
    const dataBreakpoints = [...managed.dataBreakpoints.values()];
    const settle = managed.breakpointQueue.catch(() => undefined);
    if (managed.poolEntry) {
      this.idlePool.release(managed.poolEntry, {
        settle,
        sourceFiles,
        functionBreakpoints,
        instructionBreakpoints,
        dataBreakpoints,
      });
      managed.poolEntry = undefined;
      return;
    }
    const entry = managed.signature
      ? this.idlePool.park({
          signature: managed.signature,
          host: managed.host,
          payload: {
            capabilities: { ...managed.summary.capabilities },
            launchPayload: managed.launchPayload ?? {},
            settle,
            sourceFiles,
            functionBreakpoints,
            instructionBreakpoints,
            dataBreakpoints,
          },
        })
      : undefined;
    if (!entry) {
      managed.host.dispose();
    }
  }

  /** 卸载会话的状态机与反向请求监听 */
  private detachSessionListeners(managed: ManagedSession): void {
    managed.disposeStateMachine?.();
    managed.disposeStateMachine = undefined;
    managed.disposeReverseHandlers?.();
    managed.disposeReverseHandlers = undefined;
  }

  /** 将会话断点并入该线程待应用表（同文件同位置覆盖） */
  private stashSessionBreakpoints(managed: ManagedSession): void {
    if (managed.sourceBreakpoints.size === 0) {
      return;
    }
    const threadId = managed.summary.threadId;
    const table =
      this.pendingBreakpoints.get(threadId) ?? new Map<string, DapSourceBreakpointInput[]>();
    for (const [file, entries] of managed.sourceBreakpoints) {
      const merged = new Map<number, DapSourceBreakpointInput>();
      for (const entry of table.get(file) ?? []) {
        merged.set(entry.line, entry);
      }
      for (const entry of entries) {
        merged.set(entry.line, entry);
      }
      table.set(file, [...merged.values()].sort((left, right) => left.line - right.line));
    }
    this.pendingBreakpoints.set(threadId, table);
  }

  /** 会话移除后重算活跃线程 */
  private refreshActiveThread(threadId: string): void {
    if (this.activeThreadId !== threadId) {
      return;
    }
    const remaining = [...this.sessions.values()];
    const root = remaining.find((managed) => !managed.parentThreadId);
    this.activeThreadId = (root ?? remaining[0])?.summary.threadId;
  }

  /** 校验适配器能力 */
  private requireCapability(
    managed: ManagedSession,
    capability: string,
    label: string,
  ): void {
    if (managed.summary.capabilities[capability] === true) {
      return;
    }
    throw new Error(`当前适配器不支持${label}（${capability}）`);
  }

  /** 生成会话初始摘要 */
  private initialSummary(
    threadId: string,
    adapterId: string,
    program: string,
    cwd: string,
    parentThreadId?: string,
  ): DapSessionSummary {
    const now = new Date().toISOString();
    return {
      id: `${threadId}-${Date.now()}`,
      threadId,
      adapter: adapterId,
      program,
      state: 'launching',
      status: 'launching',
      cwd,
      launchedAt: now,
      lastUsedAt: now,
      capabilities: {},
      breakpointFiles: 0,
      breakpointCount: 0,
      functionBreakpointCount: 0,
      outputBytes: 0,
      outputTruncated: false,
      exitCode: null,
      needsConfigurationDone: true,
      ...(parentThreadId ? { parentThreadId } : {}),
    };
  }

  /** 生成动态摘要 */
  private snapshot(managed: ManagedSession): DapSessionSummary {
    const output = managed.host.output();
    let breakpointCount = 0;
    for (const entries of managed.sourceBreakpoints.values()) {
      breakpointCount += entries.length;
    }
    return {
      ...managed.summary,
      status: managed.summary.state,
      breakpointFiles: managed.sourceBreakpoints.size,
      breakpointCount,
      functionBreakpointCount: managed.functionBreakpoints.size,
      outputBytes: managed.host.outputTotalBytes(),
      outputTruncated: output.truncated,
      exitCode: managed.debuggeeExitCode ?? managed.host.exitCode(),
      ...(managed.children.size > 0 ? { childSessionIds: [...managed.children] } : {}),
    };
  }

  /** 创建托管会话记录 */
  private createManaged(input: {
    summary: DapSessionSummary;
    host: DapHostSession;
    cwd: string;
    parentThreadId?: string;
    approveReverseRequest?: DapProcessApproval;
  }): ManagedSession {
    const { summary, parentThreadId } = input;
    if (parentThreadId) {
      summary.parentThreadId = parentThreadId;
      this.sessions.get(parentThreadId)?.children.add(summary.threadId);
    }
    return {
      summary,
      host: input.host,
      cwd: input.cwd,
      sourceBreakpoints: new Map(),
      functionBreakpoints: new Map(),
      instructionBreakpoints: new Map(),
      dataBreakpoints: new Map(),
      children: new Set(),
      breakpointQueue: Promise.resolve(),
      sourceSyncDirty: new Set(),
      sourceSyncWaiters: new Map(),
      sourceSyncScheduled: false,
      ...(parentThreadId ? { parentThreadId } : {}),
      ...(input.approveReverseRequest
        ? { approveReverseRequest: input.approveReverseRequest }
        : {}),
    };
  }

  /** 断点变更串行执行 */
  private enqueueBreakpoint<T>(
    managed: ManagedSession,
    action: () => Promise<T>,
  ): Promise<T> {
    const run = managed.breakpointQueue.then(action, action);
    managed.breakpointQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  /** 安装反向请求处理器（统一走审批门，缺省拒绝），返回卸载函数 */
  private installReverseHandlers(host: DapHostSession, threadId: string): () => void {
    const managed = this.sessions.get(threadId);
    const adapterId = managed?.summary.adapter;
    return installDapReverseRequestHandlers({
      host,
      ...(adapterId ? { adapterId } : {}),
      // info 每次审批实时读取最新回调，保证 setReverseApproval 刷新生效
      approve: (request) => {
        const handler = this.sessions.get(threadId)?.approveReverseRequest;
        return handler ? handler(request) : undefined;
      },
      runInTerminal: (request) =>
        runDapTerminalProgram({
          request,
          onOutput: (chunk) => this.sessions.get(threadId)?.host.noteOutput(chunk),
          onObserve: (unsubscribe) => {
            const target = this.sessions.get(threadId);
            if (target) {
              target.disposeOutput = unsubscribe;
            }
          },
        }),
      ...(adapterId && adapterId !== 'custom'
        ? { startDebugging: (request) => this.startChildFromReverse(threadId, request) }
        : {}),
    });
  }

  /** 反向 startDebugging 创建子调试会话 */
  private async startChildFromReverse(
    threadId: string,
    request: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const parent = this.sessions.get(threadId);
    if (!parent) {
      throw new Error('当前线程没有调试会话');
    }
    const configuration =
      request.configuration && typeof request.configuration === 'object'
        ? (request.configuration as Record<string, unknown>)
        : {};
    const program = typeof configuration.program === 'string' ? configuration.program : '';
    await this.launch({
      threadId: `${threadId}#child-${Date.now()}`,
      program,
      cwd: typeof configuration.cwd === 'string' ? configuration.cwd : parent.cwd,
      adapter: parent.summary.adapter,
      launchArgs: configuration,
      parentThreadId: threadId,
      processApproved: true,
      ...(parent.approveReverseRequest
        ? { approveReverseRequest: parent.approveReverseRequest }
        : {}),
    });
    // info 子会话不抢占父会话的激活状态
    this.activeThreadId = threadId;
    return {};
  }

  /** 订阅适配器事件驱动会话状态机（覆盖无等待者的异步事件），返回退订 */
  private attachStateMachine(host: DapHostSession, managed: ManagedSession): () => void {
    return host.onEvent((event) => {
      const summary = managed.summary;
      if (event.event === 'stopped') {
        this.applyStopEvent(managed, event);
        return;
      }
      if (event.event === 'continued') {
        const body = event.body ?? {};
        summary.state = 'running';
        summary.dapThreadId =
          typeof body.threadId === 'number' ? body.threadId : summary.dapThreadId;
        summary.frameId = undefined;
        summary.frameName = undefined;
        summary.source = undefined;
        summary.line = undefined;
        summary.column = undefined;
        summary.instructionPointerReference = undefined;
        this.notifyChange('continued', managed);
        return;
      }
      if (event.event === 'exited') {
        const body = event.body ?? {};
        if (typeof body.exitCode === 'number') {
          managed.debuggeeExitCode = body.exitCode;
        }
        summary.state = 'terminated';
        this.notifyChange('exited', managed);
        // info debuggee 退出后留出短窗口收取 terminated 等收尾事件，再强制清理
        this.scheduleExitCleanup(managed, EXIT_GRACE_MS);
        return;
      }
      if (event.event === 'terminated') {
        summary.state = 'terminated';
        this.notifyChange('terminated', managed);
        // info 适配器已终止：缩短宽限窗口并尽快回收监听器/定时器/socket
        this.scheduleExitCleanup(managed, TERMINATED_FLUSH_MS);
      }
    });
  }

  /** 排程退出收尾清理（重复事件按最新窗口重置，不阻塞进程退出） */
  private scheduleExitCleanup(managed: ManagedSession, delayMs: number): void {
    if (managed.exitGraceTimer) {
      clearTimeout(managed.exitGraceTimer);
    }
    const timer = setTimeout(() => {
      managed.exitGraceTimer = undefined;
      // info 自然结束后优先入池复用，适配器已退出时再硬清理
      this.retireThread(managed.summary.threadId);
    }, delayMs);
    timer.unref?.();
    managed.exitGraceTimer = timer;
  }

  /** 发送继续/步进并等待停止 */
  private async runAndAwaitStop(
    command: string,
    threadId: string | undefined,
    timeoutMs: number,
  ): Promise<DapContinueOutcome> {
    const managed = this.requireSession(threadId);
    const dapThreadId = managed.summary.dapThreadId ?? 1;
    const requestOptions: DapRequestOptions = { timeoutMs };
    managed.summary.state = 'running';
    // info 清掉上一轮残留的 stopped，再注册本次等待
    managed.host.clearEventBacklog('stopped');
    const stopped = managed.host.waitForEvent('stopped', timeoutMs);
    await managed.host.request(
      command,
      command === 'pause' ? { threadId: dapThreadId } : { threadId: dapThreadId },
      requestOptions,
    );
    const event = await stopped;
    if (!event) {
      return { state: 'running', timedOut: true };
    }
    await this.captureStop(managed, event);
    return {
      state: managed.summary.state,
      timedOut: false,
      ...(managed.summary.stopReason ? { stopReason: managed.summary.stopReason } : {}),
      ...(managed.summary.dapThreadId !== undefined
        ? { dapThreadId: managed.summary.dapThreadId }
        : {}),
      ...(managed.summary.frameId !== undefined ? { frameId: managed.summary.frameId } : {}),
    };
  }

  /** 等待停止事件并更新摘要 */
  private async awaitStop(threadId: string, timeoutMs: number): Promise<DapSessionSummary> {
    const managed = this.requireSession(threadId);
    const event = await managed.host.waitForEvent('stopped', timeoutMs);
    if (event) {
      await this.captureStop(managed, event);
    } else {
      managed.summary.state = 'running';
    }
    return this.snapshot(managed);
  }

  /** 捕获停止位置（事件未带栈帧时补请求一次） */
  private async captureStop(
    managed: ManagedSession,
    event: { body?: Record<string, unknown> },
  ): Promise<void> {
    this.applyStopEvent(managed, event);
    if (managed.summary.frameId !== undefined) {
      return;
    }
    const threadId = managed.summary.dapThreadId ?? 1;
    try {
      const response = await managed.host.request(
        'stackTrace',
        { threadId, startFrame: 0, levels: 1 },
        { timeoutMs: 5000 },
      );
      const frames = response.body?.stackFrames;
      if (Array.isArray(frames) && frames[0]) {
        this.applyStopEvent(managed, {
          body: {
            reason: managed.summary.stopReason,
            threadId,
            stackFrames: frames,
          },
        });
      }
    } catch {
      // info 栈帧捕获失败不影响停止状态
    }
  }

  /** 写入停止事件信息 */
  private applyStopEvent(managed: ManagedSession, event: { body?: Record<string, unknown> }): void {
    const body = event.body ?? {};
    managed.summary.state = 'stopped';
    managed.summary.stopReason =
      typeof body.reason === 'string' ? body.reason : 'unknown';
    managed.summary.dapThreadId =
      typeof body.threadId === 'number' ? body.threadId : managed.summary.dapThreadId;
    const frames = body.stackFrames;
    if (Array.isArray(frames) && frames[0] && typeof frames[0] === 'object') {
      const frame = frames[0] as Record<string, unknown>;
      managed.summary.frameId = typeof frame.id === 'number' ? frame.id : undefined;
      managed.summary.frameName =
        typeof frame.name === 'string' ? frame.name : undefined;
      managed.summary.line = typeof frame.line === 'number' ? frame.line : undefined;
      managed.summary.column =
        typeof frame.column === 'number' ? frame.column : undefined;
      const source = frame.source;
      managed.summary.source =
        source && typeof source === 'object' && typeof (source as { path?: unknown }).path === 'string'
          ? ((source as { path: string }).path)
          : undefined;
      managed.summary.instructionPointerReference =
        typeof frame.instructionPointerReference === 'string'
          ? frame.instructionPointerReference
          : undefined;
    }
    const description =
      typeof body.description === 'string'
        ? body.description
        : typeof body.text === 'string'
          ? body.text
          : undefined;
    managed.summary.stopDescription = description;
    this.notifyChange('stopped', managed);
  }

  /** 解析适配器 */
  /** 校验程序路径 */
  private async validateProgram(
    program: string,
    cwd: string,
    adapter: DapAdapterDefinition,
  ): Promise<string> {
    const absolute = path.isAbsolute(program) ? path.normalize(program) : path.resolve(cwd, program);
    const stat = await fs.stat(absolute).catch(() => null);
    if (!stat) {
      throw new Error(`调试目标不存在：${program}`);
    }
    if (stat.isDirectory() && adapter.acceptsDirectoryProgram !== true) {
      throw new Error(`调试目标是目录：${program}（该适配器不支持目录）`);
    }
    return absolute;
  }

  /** 读取会话（无则抛错） */
  private requireSession(threadId?: string): ManagedSession {
    const managed = this.resolveSession(threadId);
    if (!managed) {
      throw new Error('当前线程没有调试会话，请先 launch 或 attach');
    }
    managed.summary.lastUsedAt = new Date().toISOString();
    return managed;
  }

  /** 解析会话 */
  private resolveSession(threadId?: string): ManagedSession | undefined {
    const key = threadId ?? this.activeThreadId;
    return key ? this.sessions.get(key) : undefined;
  }
}

/** 进程级会话管理器 */
export const dapSessionManager = new DapSessionManager({
  reuseLogSink: (line) => aiLogger.info(line),
});
