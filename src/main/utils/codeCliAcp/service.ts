// info CodeCliAcpService：主进程 ACP 会话编排门面
// info 组装 connection/suspend/permission/resume/reconcile/registry，承载：
// info 并发上限（LRU 挂起）/ per-thread 消息队列（turnEnd 续发）/ prelude 注入 /
// info 事件总线（gen+seq）/ 意外退出 error 收敛（恢复入口统一走 ensureSession）/ 日志脱敏

import type {
  AcpElicitationAction,
  AcpElicitationValue,
  AcpErrorKind,
  AcpEventPayload,
  AcpPromptBlock,
  AcpSessionInit,
  AcpSessionState,
  CliSpawnSpec,
  CodeCliAcpBinding,
  NormalizedAcpUpdate,
  PendingElicitation,
  PendingPermission,
} from '../../../shared/types/codeCliAcp';
import type { AcpElicitationRequest, AcpElicitationRespond } from './connection';
import { buildElicitationResponse } from './acpElicitationCore';
import type { CodeCli, CodeCliAcpPreset } from '../../../shared/types/codeCli';
import { createPermissionRouter } from './permission-router';
import { createSuspendController } from './suspend';
import { planReconcile } from './reconcile';
import { repairNpxCache } from './npx-repair';
import { SessionResumeError, isSessionNotFoundError } from './resume';
import { planEviction } from './error-eviction';
import { classifyAcpStartFailure } from './acp-error';
import { projectUpdateToHandshake, snapshotFromSessionInit, type AcpHandshakeSnapshot } from './catalog';
import {
  combineAcpSessionTreeCost,
  diffAcpUsage,
  normalizeAcpUsageSnapshot,
  resolveAcpUsageKey,
  type AcpUsageDelta,
  type AcpUsageSnapshot,
} from './acpUsageCostCore';

// info W7 换绑策略常量（design Q8–Q10 固化）
// info Q8：换绑/关闭旧 CLI 进程立即强杀（进程树），旧 transcript 由宿主保留，不做跨进程复用
// info Q9：交接摘要滑窗上限（字符，保留尾部）；超出截断以适配新 agent 上下文预算
const HANDOFF_SUMMARY_MAX_CHARS = 8_000;
// info Q10：选中「智能体+」不改变 Composer 模式语义归属（模式仍由用户选择驱动，ACP 仅附加会话绑定）

// info [acp-timing] prompt 阶段耗时日志（仅 YUNA_ACP_TIMING=1 时输出）
const acpServiceTimingLog = (stage: string, extra?: string): void => {
  if (process.env.YUNA_ACP_TIMING !== '1') return;
  // eslint-disable-next-line no-console
  console.warn(`[acp-timing] ${new Date().toISOString()} ${stage}${extra ? ` ${extra}` : ''}`);
};

// info 并发上限（同时存活进程数；超出 LRU 挂起最久空闲会话）
const DEFAULT_MAX_ACTIVE_SESSIONS = 3;
// info 挂起空闲扫描周期（ms）
const IDLE_SCAN_INTERVAL_MS = 60_000;
// info 默认空闲挂起阈值（ms）
const DEFAULT_IDLE_TTL_MS = 600_000;
// info 回合无响应告警阈值（ms，无任何事件即认为疑似卡死并提示）
const DEFAULT_TURN_STALL_WARN_MS = 120_000;
// info 回合无响应自动中止阈值（ms，0 关闭；env YUAN_ACP_TURN_IDLE_MS 可覆盖）
const DEFAULT_TURN_IDLE_TIMEOUT_MS = 300_000;
// info 自动中止后 cancel → kill 宽限（ms）
const TURN_ABORT_KILL_GRACE_MS = 3_000;
// info 用户 stop 后 cancel → kill 升级延迟（ms）
const TURN_STOP_KILL_DELAY_MS = 3_000;
// info elicitation 默认超时（5min；超时提交当前值，无变更则取消）
const DEFAULT_ELICITATION_TIMEOUT_MS = 300_000;
// info 回合看门狗中止文案
const TURN_IDLE_ABORT_MESSAGE = '回合长时间无响应，已自动中止（可重试或重启会话）';

// info 解析毫秒环境变量（非法值回落默认；0 表示关闭）
function resolveMsEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') {
    return fallback;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

// info 服务依赖（全部可注入便于测试）
export interface CodeCliAcpServiceDeps {
  // info 并发上限（测试可覆盖）
  maxActiveSessions?: number;
  // info 可注入时钟
  now?: () => number;
  // info 创建连接（含 spawn+握手+session 恢复；实现封装于 createAcpConnection，测试 mock）
  createConnection: (threadId: string, cliId: CodeCli, preset: CodeCliAcpPreset, mode?: string | null, model?: string | null) => Promise<{
    initialize: () => Promise<{ protocolVersion: number; authMethods: AcpSessionInit['authMethods'] }>;
    newSession: (cwd: string, resumeMeta?: unknown) => Promise<AcpSessionInit>;
    loadSession: (sid: string, cwd: string, mode: 'meta' | 'load') => Promise<AcpSessionInit | null>;
    sendPrompt: (threadId: string, blocks: AcpPromptBlock[]) => Promise<{ stopReason: string }>;
    cancel: () => void;
    // info 配置项切换下发（T29：session/set_config_option 封装，测试 mock）
    setConfigOption?: (configId: string, value: string) => Promise<void>;
    // info 认证（T14：session/authenticate；mock 可省略）
    authenticate?: (methodId: string) => Promise<void>;
    // info 分叉/列举/关闭/扩展（T19/T20；mock 可省略）
    forkSession?: (sessionId: string, cwd: string) => Promise<{ acpSessionId: string }>;
    listSessions?: () => Promise<unknown>;
    closeSession?: (sessionId: string) => Promise<void>;
    extRequest?: (method: string, params: unknown) => Promise<unknown>;
    kill: () => Promise<void>;
    onUpdate: ((u: NormalizedAcpUpdate) => void) | null;
    onExit?: ((code: number | null) => void) | null;
    // info 可写权限回调（T25：真实连接透传，service 接线赋值；mock 可省略）
    onPermissionRequest?:
      | ((
          request: { toolCallId: string; kind: string; subject?: string; options: PendingPermission['options'] },
          respond: (optionId: string | null) => void,
        ) => void)
      | null;
    // info 可写 elicitation 回调（真实连接透传，service 接线赋值；mock 可省略）
    onElicitationRequest?: ((request: AcpElicitationRequest, respond: AcpElicitationRespond) => void) | null;
  }>;
  // info 合成 spawn 规格（mise bin + env 注入）
  getSpawnSpec: (cliId: CodeCli, mode?: string | null) => Promise<CliSpawnSpec>;
  // info 取 CLI 的 ACP 预设
  getPreset: (cliId: CodeCli) => CodeCliAcpPreset;
  // info 事件发布（主进程广播层）
  publish: (payload: AcpEventPayload) => void;
  // info 读工作区上下文（prelude 用；cwd 为会话工作区路径）
  readWorkspaceContext: (cwd: string) => Promise<{ workspace: string; agentsDigest: string; skillIndex: string }>;
  // info 换绑交接摘要来源（T47：宿主自持 transcript 摘要；可选，缺省不注入）
  readHandoffSummary?: (threadId: string) => string | null | Promise<string | null>;
  // info binding 持久化回调（T20：快照存储层注入；binding 变更点回写，可选便于旧测试兼容）
  onBindingPersist?: (binding: CodeCliAcpBinding) => void;
  // info 回合终结回调（正文落库由 handler 层接线消息存储；成功/取消/异常统一走此出口）
  onTurnFinished?: (threadId: string, assistantText: string, cliId: CodeCli) => void;
  // info 握手能力缓存回写回调（按 cliId 落库；缺省不持久化，便于旧测试兼容）
  persistHandshake?: (cliId: string, snapshot: AcpHandshakeSnapshot) => void;
  // info 回合无响应告警阈值（ms，测试可覆盖）
  turnStallWarnMs?: number;
  // info 回合无响应自动中止阈值（ms，测试可覆盖，0 关闭）
  turnIdleTimeoutMs?: number;
  // info 自动中止后 cancel→kill 宽限（ms，测试可覆盖）
  turnKillGraceMs?: number;
  // info 用户 stop 后 cancel→kill 升级延迟（ms，测试可覆盖）
  turnStopKillDelayMs?: number;
  // info 进程 spawn 登记回调（孤儿收割注册表接线；缺省不登记）
  onProcessSpawn?: (info: { pid: number; threadId: string; cliId: CodeCli }) => void;
  // info 进程退出注销回调（与 onProcessSpawn 配对）
  onProcessExit?: (pid: number) => void;
  // info elicitation 默认超时（ms，宿主未指定时使用；测试可覆盖）
  elicitationTimeoutMs?: number;
  // info 读取持久化的会话用量快照（重启/重连恢复基线；缺省不恢复）
  readAcpUsageSnapshot?: (threadId: string) => AcpUsageSnapshot | null;
  // info 持久化会话用量快照（累计值；缺省不落盘）
  persistAcpUsageSnapshot?: (threadId: string, snapshot: AcpUsageSnapshot) => void;
  // info 回合末用量增量回调（记账到统计/成本归因层）
  onAcpUsage?: (input: {
    threadId: string;
    cliId: CodeCli;
    modelId: string;
    usage: Omit<AcpUsageDelta, 'costAmount' | 'costCurrency'>;
    costAmount?: number;
    costCurrency?: string;
    usageKey: string;
    at: number;
  }) => void;
  // info 读取线程真实子代理成本（树成本与父报告重合部分；缺省按 0）
  readAcpSubagentSpend?: (
    threadId: string,
    modelId: string,
  ) => { treeCost: number; overlapCost: number } | null;
}

// info 内部会话运行时
interface SessionRuntime {
  // info 会话绑定（持久化部分）
  binding: CodeCliAcpBinding;
  // info CLI ACP 预设
  preset: CodeCliAcpPreset;
  // info 空闲挂起控制器（单会话状态机）
  suspend: ReturnType<typeof createSuspendController>;
  // info 最近 stderr（npx 缓存自愈判定用）
  recentStderr: string;
  // info 当前连接
  conn: NonNullable<CodeCliAcpServiceDeps['createConnection']> extends (...args: never[]) => Promise<infer C> ? C : never;
  // info 握手上报的鉴权方法（T29 auth 卡数据源）
  authMethods?: AcpSessionInit['authMethods'];
  // info 换绑交接摘要（T47：旧会话 transcript 摘要，注入新会话首 prompt）
  handoffSummary?: string | null;
  // info 状态
  state: AcpSessionState;
  // info 事件序号（会话内单调递增）
  seq: number;
  // info 消息队列
  queue: { id: string; text: string }[];
  // info prelude 待注入标记
  pendingPrelude: boolean;
  // info 回合进行中标记
  turnActive: boolean;
  // info 当前回合 assistant 正文累积（message_delta 增量拼接；turnEnd 落库后清空）
  turnAssistantText: string;
  // info 上次活动时间
  lastActivityAt: number;
  // info 挂起中标记（防恢复竞态）
  recovering: boolean;
  // info 用户主动 stop 标记（区分意外退出）
  userStopped: boolean;
  // info 当前回合开始时间（epoch ms，0 表示无回合）
  turnStartedAt: number;
  // info 本回合是否已推送卡死告警（活动恢复后重置）
  turnStalledWarned: boolean;
  // info 回合无响应告警定时器
  turnWarnTimer: NodeJS.Timeout | null;
  // info 回合无响应中止定时器（含 cancel→kill 升级）
  turnAbortTimer: NodeJS.Timeout | null;
  // info 最近一次 spawn 的子进程 pid（退出注销注册表用）
  lastProcessPid: number | null;
  // info CLI 上报的当前模型（用量/成本归因模型 id 兜底）
  observedModelId?: string;
  // info 最近一次会话累计用量快照（CLI 上报）
  usage: AcpUsageSnapshot | null;
  // info 已入账的用量快照基线（回合末增量记账依据）
  accountedUsage: AcpUsageSnapshot | null;
}

// info ACP 服务错误（携带错误分类供渲染层引导）
export class AcpServiceError extends Error {
  // info 错误分类
  errorKind: AcpErrorKind;

  constructor(errorKind: AcpErrorKind, message: string) {
    super(message);
    this.errorKind = errorKind;
  }
}

// info 待填写 elicitation 状态（表单 + 应答回调 + 超时定时器）
interface PendingElicitationState {
  // info 对外快照（可恢复）
  pending: PendingElicitation;
  // info 应答回调（JSON-RPC 回写）
  respond: AcpElicitationRespond;
  // info 超时定时器
  timer: NodeJS.Timeout | null;
  // info 表单当前值（渲染层输入同步；超时提交依据）
  currentValues: Record<string, AcpElicitationValue>;
}

// info CodeCliAcpService（每应用单例，主进程持有）
export class CodeCliAcpService {
  // info 并发上限
  private readonly maxActive: number;
  private readonly deps: CodeCliAcpServiceDeps;
  // info 会话运行时表：threadId → runtime
  private readonly sessions = new Map<string, SessionRuntime>();
  // info 队列自增 id
  private queueSeq = 0;
  // info 空闲扫描定时器
  private idleTimer: NodeJS.Timeout | null = null;
  // info 权限路由器（enqueue → permission_pending 广播；epoch 防误答；超时自动拒绝）
  private readonly permissionRouter: ReturnType<typeof createPermissionRouter>;
  // info 已 dispose 标记（幂等）
  private disposed = false;
  // info 回合无响应告警阈值
  private readonly turnStallWarnMs: number;
  // info 回合无响应自动中止阈值（0 关闭）
  private readonly turnIdleTimeoutMs: number;
  // info 自动中止后 cancel→kill 宽限
  private readonly turnKillGraceMs: number;
  // info 用户 stop 后 cancel→kill 升级延迟
  private readonly turnStopKillDelayMs: number;
  // info elicitation 默认超时（宿主未指定时）
  private readonly elicitationTimeoutMs: number;
  // info 待填写 elicitation：threadId → (requestId → 状态)
  private readonly elicitations = new Map<string, Map<string, PendingElicitationState>>();

  constructor(deps: CodeCliAcpServiceDeps) {
    this.deps = deps;
    this.maxActive = deps.maxActiveSessions ?? DEFAULT_MAX_ACTIVE_SESSIONS;
    this.turnStallWarnMs = deps.turnStallWarnMs ?? DEFAULT_TURN_STALL_WARN_MS;
    this.turnIdleTimeoutMs =
      deps.turnIdleTimeoutMs ?? resolveMsEnv('YUAN_ACP_TURN_IDLE_MS', DEFAULT_TURN_IDLE_TIMEOUT_MS);
    this.turnKillGraceMs = deps.turnKillGraceMs ?? TURN_ABORT_KILL_GRACE_MS;
    this.turnStopKillDelayMs = deps.turnStopKillDelayMs ?? TURN_STOP_KILL_DELAY_MS;
    this.elicitationTimeoutMs = deps.elicitationTimeoutMs ?? DEFAULT_ELICITATION_TIMEOUT_MS;
    // info 权限路由：变化回调经会话表 emit 广播 permission_pending（会话已删则静默）
    this.permissionRouter = createPermissionRouter((threadId, list) => {
      const target = this.sessions.get(threadId);
      if (target) {
        this.emit(target, { lifecycle: { kind: 'permission_pending', list } });
      }
    }, () => this.deps.now?.() ?? Date.now());
    this.permissionRouter.startTimeoutScanner();
    // info 启动空闲扫描（1min tick）
    this.idleTimer = setInterval(() => {
      void this.scanIdle();
    }, IDLE_SCAN_INTERVAL_MS);
    this.idleTimer.unref?.();
  }

  // info 发布事件（gen/seq 自动填充）
  private emit(runtime: SessionRuntime, partial: Omit<AcpEventPayload, 'gen' | 'seq' | 'source' | 'threadId'>): void {
    runtime.seq += 1;
    this.deps.publish({
      threadId: runtime.binding.threadId,
      gen: runtime.binding.gen,
      seq: runtime.seq,
      source: 'codecli-acp',
      ...partial,
    });
  }

  // info 推状态变化
  private emitState(runtime: SessionRuntime, state: AcpSessionState, errorKind?: AcpErrorKind, message?: string): void {
    runtime.state = state;
    this.emit(runtime, { lifecycle: { kind: 'state_change', state, errorKind, message } });
  }

  // info 回写 binding（T20：sid 固化/gen 递增/配置变更时同步持久化层）
  private persistBinding(runtime: SessionRuntime): void {
    this.deps.onBindingPersist?.({ ...runtime.binding });
  }

  // info 当前时间（测试可注入时钟）
  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  // info 清理回合看门狗定时器（回合终结/重启/关闭时调用）
  private clearTurnWatchdog(runtime: SessionRuntime): void {
    if (runtime.turnWarnTimer) {
      clearTimeout(runtime.turnWarnTimer);
      runtime.turnWarnTimer = null;
    }
    if (runtime.turnAbortTimer) {
      clearTimeout(runtime.turnAbortTimer);
      runtime.turnAbortTimer = null;
    }
  }

  // info 重挂回合看门狗：告警 → 中止（cancel → 宽限 kill）
  private armTurnWatchdog(runtime: SessionRuntime): void {
    this.clearTurnWatchdog(runtime);
    if (!runtime.turnActive) {
      return;
    }
    runtime.turnStalledWarned = false;
    if (this.turnStallWarnMs > 0 && (this.turnIdleTimeoutMs <= 0 || this.turnStallWarnMs < this.turnIdleTimeoutMs)) {
      runtime.turnWarnTimer = setTimeout(() => {
        if (!runtime.turnActive || runtime.state !== 'active') {
          return;
        }
        // info 等待用户审批不算卡死：顺延告警
        if (this.permissionRouter.listPending(runtime.binding.threadId).length > 0) {
          this.armTurnWatchdog(runtime);
          return;
        }
        runtime.turnStalledWarned = true;
        this.emit(runtime, {
          lifecycle: {
            kind: 'turn_stalled',
            phase: 'warning',
            idleMs: Math.max(0, this.now() - runtime.lastActivityAt),
          },
        });
      }, this.turnStallWarnMs);
      runtime.turnWarnTimer.unref?.();
    }
    if (this.turnIdleTimeoutMs > 0) {
      runtime.turnAbortTimer = setTimeout(() => {
        if (!runtime.turnActive) {
          return;
        }
        // info 等待用户审批不算卡死：顺延中止窗口
        if (this.permissionRouter.listPending(runtime.binding.threadId).length > 0) {
          this.armTurnWatchdog(runtime);
          return;
        }
        this.abortStalledTurn(runtime);
      }, this.turnIdleTimeoutMs);
      runtime.turnAbortTimer.unref?.();
    }
  }

  // info 回合无响应自动中止：广播中止态 → cancel → 宽限后 kill 并强制收敛回合
  private abortStalledTurn(runtime: SessionRuntime): void {
    const idleMs = Math.max(0, this.now() - runtime.lastActivityAt);
    this.emit(runtime, {
      lifecycle: { kind: 'turn_stalled', phase: 'aborting', idleMs },
    });
    try {
      runtime.conn.cancel();
    } catch {
      // info cancel 失败仍走宽限 kill
    }
    this.clearTurnWatchdog(runtime);
    runtime.turnAbortTimer = setTimeout(() => {
      if (!runtime.turnActive) {
        return;
      }
      // info 不续发队列：会话即将被 kill，队列保留待重启/ensure 后恢复
      this.settleTurn(runtime, TURN_IDLE_ABORT_MESSAGE, { drainQueue: false });
      void runtime.conn.kill().catch(() => undefined);
    }, this.turnKillGraceMs);
    runtime.turnAbortTimer.unref?.();
  }

  // info 回合活动信号：刷新活动时间并重挂看门狗（update/权限/prompt 共用）
  private bumpTurnActivity(runtime: SessionRuntime): void {
    runtime.lastActivityAt = this.now();
    runtime.suspend.bumpActivity();
    if (runtime.turnActive) {
      this.armTurnWatchdog(runtime);
    }
  }

  // info 统一回合收敛：复位状态 + 落库/事件 + 可选续发队列（幂等：非回合中仅续发）
  private settleTurn(
    runtime: SessionRuntime,
    error?: string,
    options?: { drainQueue?: boolean },
  ): boolean {
    const wasActive = runtime.turnActive;
    runtime.turnActive = false;
    runtime.turnStartedAt = 0;
    runtime.turnStalledWarned = false;
    runtime.userStopped = false;
    this.clearTurnWatchdog(runtime);
    runtime.lastActivityAt = this.now();
    if (!wasActive) {
      if (options?.drainQueue) {
        this.drainQueue(runtime);
      }
      return false;
    }
    this.finishTurnInternal(runtime, error);
    if (options?.drainQueue) {
      this.drainQueue(runtime);
    }
    return true;
  }

  // info 续发队列：仅在会话存活时发送（进程死/恢复中保留队列，待 ensure 后恢复）
  private drainQueue(runtime: SessionRuntime): void {
    if (runtime.state !== 'active' || runtime.recovering) {
      return;
    }
    const next = runtime.queue.shift();
    if (!next) {
      return;
    }
    this.emit(runtime, { lifecycle: { kind: 'queue_sync', items: [...runtime.queue] } });
    void this.prompt(runtime.binding.threadId, [{ type: 'text', text: next.text }]).catch(() => undefined);
  }

  // info 终态错误驱逐：依错误分类清除持久化 sid / model
  private evictOnError(runtime: SessionRuntime, error: unknown): void {
    const plan = planEviction({ message: error instanceof Error ? error.message : String(error) });
    let changed = false;
    if (plan.clearSessionId && runtime.binding.acpSessionId !== null) {
      runtime.binding.acpSessionId = null;
      changed = true;
    }
    if (plan.clearModel && runtime.binding.model) {
      runtime.binding.model = null;
      changed = true;
    }
    if (changed) {
      this.persistBinding(runtime);
    }
  }

  // info 启动会话：并发检查 → 建连 → 绑定 → session_assigned（cwd 可选覆盖：IDE 工作区优先于 spec 缺省）
  async startSession(threadId: string, cliId: CodeCli, cwd?: string): Promise<AcpSessionInit> {
    if (this.disposed) {
      throw new AcpServiceError('unknown', 'service disposed');
    }
    if (this.sessions.has(threadId)) {
      throw new AcpServiceError('unknown', `session already exists for thread ${threadId}`);
    }
    // info 并发上限：超限时尝试 LRU 挂起最久空闲会话
    const active = [...this.sessions.values()].filter((s) => !this.isDormant(s));
    if (active.length >= this.maxActive) {
      const evicted = await this.tryEvict(threadId);
      if (!evicted) {
        throw new AcpServiceError('concurrency_limit', `最多同时运行 ${this.maxActive} 个编码 CLI 会话`);
      }
    }
    acpServiceTimingLog(`start:getPreset ${threadId} ${cliId}`);
    const preset = this.deps.getPreset(cliId);
    acpServiceTimingLog(`start:getSpawnSpec ${threadId} ${cliId}`);
    const spec = await this.deps.getSpawnSpec(cliId);
    acpServiceTimingLog(`start:getSpawnSpec:done ${threadId} ${cliId}`);
    // info cwd 解析：显式 cwd（IDE 工作区）优先；spec.cwd 为主进程缺省（Electron 安装目录，仅兜底）
    const resolvedCwd = cwd || spec.cwd;
    const binding: CodeCliAcpBinding = {
      threadId,
      cliId,
      acpSessionId: null,
      model: null,
      mode: null,
      gen: 0,
      cwd: resolvedCwd,
    };
    // info 恢复持久化用量基线（同一对象同时作为当前快照与已入账基线）
    const restoredUsage = this.deps.readAcpUsageSnapshot?.(threadId) ?? null;
    const runtime: SessionRuntime = {
      binding,
      preset,
      // info 连接由 buildConnection 组装（含事件接线）
      conn: undefined as never,
      suspend: undefined as never,
      recentStderr: '',
      state: 'connecting',
      seq: 0,
      queue: [],
      pendingPrelude: true,
      turnActive: false,
      lastActivityAt: this.deps.now?.() ?? Date.now(),
      recovering: false,
      userStopped: false,
      turnAssistantText: '',
      turnStartedAt: 0,
      turnStalledWarned: false,
      turnWarnTimer: null,
      turnAbortTimer: null,
      lastProcessPid: null,
      // info 恢复基线：重启后同值快照不再重复入账
      usage: restoredUsage,
      accountedUsage: restoredUsage,
    };
    // info 空闲挂起控制器（kill 走连接层；门禁含非 active/恢复中/待权限）
    runtime.suspend = createSuspendController({
      idleTtlMs: preset.idleTtlMs ?? DEFAULT_IDLE_TTL_MS,
      kill: () => runtime.conn.kill(),
      hasPendingPermissions: () =>
        runtime.state !== 'active' ||
        runtime.recovering ||
        this.permissionRouter.listPending(threadId).length > 0,
      onStateChange: (state) => {
        if (state === 'dormant') {
          this.emitState(runtime, 'dormant');
        } else {
          runtime.state = state;
        }
      },
    });
    this.sessions.set(threadId, runtime);
    // info 单次启动尝试（buildConnection + session/new + 事件接线）
    const attempt = async (): Promise<AcpSessionInit> => {
      runtime.conn = await this.buildConnection(runtime);
      const init = await runtime.conn.newSession(resolvedCwd);
      binding.acpSessionId = init.acpSessionId;
      // info 记录 CLI 上报模型：用量归因在用户未显式选模型时使用
      if (init.currentModelId) {
        runtime.observedModelId = init.currentModelId;
      }
      // info C3：会话初始化能力落库（供连接前渲染模式/模型/配置项/可用命令）
      this.deps.persistHandshake?.(
        binding.cliId,
        snapshotFromSessionInit({ modes: init.modes, models: init.models, configOptions: init.configOptions }),
      );
      this.emitState(runtime, 'active');
      this.emit(runtime, { lifecycle: { kind: 'session_assigned', acpSessionId: init.acpSessionId } });
      // info T20：sid 固化回写持久化层
      this.persistBinding(runtime);
      return init;
    };
    let failure: unknown;
    try {
      return await attempt();
    } catch (error) {
      failure = error;
    }
    // info 启动失败：杀残留连接
    if (runtime.conn) {
      try {
        await runtime.conn.kill();
      } catch {
        // info 已退出：忽略
      }
    }
    // info npx 缓存自愈：stderr 命中损坏信号时清理缓存条目并重试一次
    if (repairNpxCache(spec, runtime.recentStderr) !== null) {
      try {
        return await attempt();
      } catch (retryError) {
        failure = retryError;
      }
    }
    // info 启动失败清理
    this.sessions.delete(threadId);
    if (runtime.conn) {
      try {
        await runtime.conn.kill();
      } catch {
        // info 已退出：忽略
      }
    }
    if (failure instanceof AcpServiceError) {
      throw failure;
    }
    // info 启动失败统一分类：ENOENT→not_installed、认证→auth_required、超时→timeout
    const classified = classifyAcpStartFailure(failure, {
      cliId,
      ...(preset.kind === 'adapter' && preset.acpBinName ? { adapterBin: preset.acpBinName } : {}),
    });
    throw new AcpServiceError(classified.kind, classified.message);
  }

  // info 组装连接并接线事件（update/exit/权限）
  private async buildConnection(runtime: SessionRuntime): Promise<
    Awaited<ReturnType<CodeCliAcpServiceDeps['createConnection']>>
  > {
    acpServiceTimingLog(`buildConnection:create ${runtime.binding.threadId} ${runtime.binding.cliId}`);
    const conn = await this.deps.createConnection(
      runtime.binding.threadId,
      runtime.binding.cliId,
      runtime.preset,
      runtime.binding.mode,
      runtime.binding.model,
    );
    acpServiceTimingLog(`buildConnection:done ${runtime.binding.threadId} ${runtime.binding.cliId}`);
    // info update 接线：规范化事件 → emit；正文增量同步累积（turnEnd 落库数据源）
    conn.onUpdate = (update) => {
      if (update.kind === 'message_delta') {
        runtime.turnAssistantText += update.text;
      }
      // info 任何 update 都视为回合活动（重挂无响应看门狗）
      this.bumpTurnActivity(runtime);
      // info CLI 上报模型同步（用量归因模型兜底；不覆盖用户期望模型 binding.model）
      if (update.kind === 'config_sync' && update.model) {
        runtime.observedModelId = update.model;
      }
      // info C3：能力类更新增量落库（模式/模型/配置项/可用命令）
      const handshakePartial = projectUpdateToHandshake(update);
      if (handshakePartial) {
        this.deps.persistHandshake?.(runtime.binding.cliId, handshakePartial);
      }
      // info 用量快照：累积落盘 + 下发时并入真实子代理树成本（重合部分只计一次）
      const outgoing = update.kind === 'config_sync' && update.usage
        ? this.enrichUsageUpdate(runtime, update)
        : update;
      this.emit(runtime, { update: outgoing });
    };
    // info 退出接线：意外退出 error 收敛（1:1 参考语义不自动重 spawn；恢复走 ensureSession）
    (conn as { onExit?: (code: number | null) => void }).onExit = (code: number | null) => {
      void this.handleExit(runtime, code);
    };
    // info stderr 累积（npx 缓存自愈判定用；截断防爆）
    (conn as { onStderr?: (chunk: string) => void }).onStderr = (chunk: string) => {
      runtime.recentStderr = (runtime.recentStderr + chunk).slice(-16384);
    };
    // info 权限接线（T25）：反向 RPC 权限请求入队路由器（notify 触发 permission_pending 广播）
    conn.onPermissionRequest = (request, respond) => {
      // info 权限到达视为会话活动（防空闲挂起/回合看门狗误杀等待中的会话）
      this.bumpTurnActivity(runtime);
      // info YOLO 自动应答（T26）：开关开启且存在 allow 系选项时直接写回（不发明空应答，无 allow 仍入队）
      if (runtime.binding.yoloAutoAnswer) {
        const allowOpt =
          request.options.find((o) => o.kind === 'allow_once') ??
          request.options.find((o) => o.kind === 'allow_always');
        if (allowOpt) {
          respond(allowOpt.optionId);
          return;
        }
      }
      this.permissionRouter.enqueue(runtime.binding.threadId, request, respond);
    };
    // info elicitation 接线：服务端表单请求 → 待填写表 + 事件广播；超时由 service 统一收敛
    conn.onElicitationRequest = (request, respond) => {
      this.enqueueElicitation(runtime, request, respond);
    };
    // info 进程注册表接线：spawn 后登记 pid（启动期孤儿收割的可靠来源）
    const pid = (conn as { handle?: { child?: { pid?: number } } }).handle?.child?.pid;
    if (typeof pid === 'number' && pid > 0) {
      runtime.lastProcessPid = pid;
      try {
        this.deps.onProcessSpawn?.({ pid, threadId: runtime.binding.threadId, cliId: runtime.binding.cliId });
      } catch {
        // info 注册失败不影响会话
      }
    }
    return conn;
  }

  // info 线程记账模型 id（优先用户所选模型，缺省回落 CLI 标识）
  private usageModelId(runtime: SessionRuntime): string {
    return runtime.binding.model?.trim() || runtime.observedModelId?.trim() || String(runtime.binding.cliId);
  }

  // info 合并父会话成本与线程真实子代理树成本（无快照返回 undefined）
  private combinedUsageCost(runtime: SessionRuntime): { amount: number; currency: string } | undefined {
    const usage = runtime.usage;
    if (!usage) {
      return undefined;
    }
    let spend: { treeCost: number; overlapCost: number } | null = null;
    try {
      spend = this.deps.readAcpSubagentSpend?.(runtime.binding.threadId, this.usageModelId(runtime)) ?? null;
    } catch {
      // info 子代理成本读取失败不影响用量下发
      spend = null;
    }
    const combined = combineAcpSessionTreeCost({
      reportedCost: usage.costAmount ?? null,
      treeCost: spend?.treeCost ?? 0,
      overlapCost: spend?.overlapCost ?? 0,
    });
    if (!(combined.total > 0)) {
      return undefined;
    }
    return { amount: combined.total, currency: usage.costCurrency ?? 'USD' };
  }

  // info 用量更新：记录累计快照、落盘，并把合并成本并入下发（含子代理树）
  private enrichUsageUpdate(
    runtime: SessionRuntime,
    update: Extract<NormalizedAcpUpdate, { kind: 'config_sync' }>,
  ): NormalizedAcpUpdate {
    const snapshot = normalizeAcpUsageSnapshot(update.usage, this.now());
    if (!snapshot) {
      return update;
    }
    runtime.usage = snapshot;
    try {
      this.deps.persistAcpUsageSnapshot?.(runtime.binding.threadId, snapshot);
    } catch {
      // info 快照落盘失败不影响回合
    }
    // info 下发统一形状：上下文沿用 used/total，富形状补 token 分腿，成本并入子代理树
    const cost = this.combinedUsageCost(runtime);
    return {
      ...update,
      usage: {
        ...(snapshot.contextUsed !== undefined ? { used: snapshot.contextUsed } : {}),
        ...(snapshot.contextWindow !== undefined ? { total: snapshot.contextWindow } : {}),
        ...(snapshot.inputTokens > 0 ? { inputTokens: snapshot.inputTokens } : {}),
        ...(snapshot.outputTokens > 0 ? { outputTokens: snapshot.outputTokens } : {}),
        ...(snapshot.cacheReadTokens > 0 ? { cacheReadTokens: snapshot.cacheReadTokens } : {}),
        ...(snapshot.cacheWriteTokens > 0 ? { cacheWriteTokens: snapshot.cacheWriteTokens } : {}),
        ...(snapshot.totalTokens !== undefined ? { totalTokens: snapshot.totalTokens } : {}),
        ...(cost ? { cost } : {}),
      },
    };
  }

  // info 回合末用量增量入账（同快照重放/重启回放不重复；零 token 增量不记账）
  private accountUsage(runtime: SessionRuntime): void {
    const next = runtime.usage;
    if (!next) {
      return;
    }
    const delta = diffAcpUsage(runtime.accountedUsage, next);
    runtime.accountedUsage = next;
    if (!delta) {
      return;
    }
    const tokens = delta.inputTokens + delta.outputTokens + delta.cacheReadTokens + delta.cacheWriteTokens;
    if (tokens <= 0) {
      return;
    }
    try {
      this.deps.onAcpUsage?.({
        threadId: runtime.binding.threadId,
        cliId: runtime.binding.cliId,
        modelId: this.usageModelId(runtime),
        usage: {
          inputTokens: delta.inputTokens,
          outputTokens: delta.outputTokens,
          cacheReadTokens: delta.cacheReadTokens,
          cacheWriteTokens: delta.cacheWriteTokens,
        },
        ...(delta.costAmount !== undefined ? { costAmount: delta.costAmount } : {}),
        ...(delta.costCurrency ? { costCurrency: delta.costCurrency } : {}),
        usageKey: resolveAcpUsageKey(runtime.binding.threadId, next),
        at: next.updatedAt,
      });
    } catch {
      // info 记账失败不阻塞回合终结
    }
  }

  // info 意外退出处理：1:1 参考语义——error 收敛后停止，恢复入口统一收敛到 ensureSession
  // info（状态卡重试/重新发送/切线程预热均会触发 ensure 重建），避免坏进程反复重 spawn 的无限循环
  private async handleExit(runtime: SessionRuntime, _code: number | null): Promise<void> {
    // info 进程已死：挂起权限全部取消（恢复后旧请求不可答，不滞留 30min）
    this.permissionRouter.cancelAll(runtime.binding.threadId);
    // info 进程已死：待填写 elicitation 同步取消（回写 cancel，渲染层卡片收敛）
    this.cancelElicitations(runtime.binding.threadId);
    // info 注册表注销（进程已退出，孤儿收割不再需要）
    if (runtime.lastProcessPid !== null) {
      try {
        this.deps.onProcessExit?.(runtime.lastProcessPid);
      } catch {
        // info 注销失败不影响收敛
      }
      runtime.lastProcessPid = null;
    }
    // info 表内守卫：runtime 已被移除（closeSession/dispose/启动失败清理的 kill 回声）时不再处理
    if (this.sessions.get(runtime.binding.threadId) !== runtime) {
      this.clearTurnWatchdog(runtime);
      return;
    }
    const wasStopped = runtime.userStopped;
    if (this.disposed) {
      this.settleTurn(runtime, 'session closed', { drainQueue: false });
      return;
    }
    // info 回合必须收敛：否则 turnActive 恒真，后续消息静默入队形成永久死锁
    this.settleTurn(
      runtime,
      wasStopped ? '已停止生成' : 'CLI 进程意外退出，可重试或重新发送消息',
      { drainQueue: false },
    );
    // info 意外退出：error 收敛（渲染层状态卡提供重试入口；退出后不自动重 spawn 防坏进程循环）
    this.emitState(runtime, 'error', 'unknown', wasStopped ? 'session closed' : 'CLI 进程意外退出，可重试或重新发送消息');
  }

  // info 重连后的会话恢复 + 配置对账（resume 三分支 + SessionNotFound 重建）
  private async resumeAfterReconnect(runtime: SessionRuntime): Promise<void> {
    // info [acp-timing] 临时插桩：resume 全程计时（含 reconcileConfig）
    const resumeStartedAt = Date.now();
    const binding = runtime.binding;
    if (!binding.acpSessionId) {
      // info 无 sid（新建会话场景）：session/new + 按 desired 对账
      const init = await runtime.conn.newSession(binding.cwd);
      binding.acpSessionId = init.acpSessionId;
      await this.reconcileConfig(runtime, init.modes.map((m) => m.id), init.currentModeId ?? null, init.currentModelId ?? null);
      acpServiceTimingLog(`resume:no-sid ${binding.threadId}`, `+${Date.now() - resumeStartedAt}ms`);
      return;
    }
    try {
      if (runtime.preset.resumeKind === 'meta') {
        const init = await runtime.conn.loadSession(binding.acpSessionId, binding.cwd, 'meta');
        // info meta 分支 CLI 可能分配新 sid，需持久化
        if (init) {
          const old = binding.acpSessionId;
          binding.acpSessionId = init.acpSessionId;
          if (old !== init.acpSessionId) {
            this.emit(runtime, {
              lifecycle: { kind: 'session_reassigned', oldSessionId: old, newSessionId: init.acpSessionId },
            });
          }
          await this.reconcileConfig(runtime, init.modes.map((m) => m.id), init.currentModeId ?? null, init.currentModelId ?? null);
        }
      } else if (runtime.preset.resumeKind === 'load') {
        await runtime.conn.loadSession(binding.acpSessionId, binding.cwd, 'load');
        // info load 分支无 init 观测值：按 desired 幂等对账
        await this.reconcileConfig(runtime, [], null, null);
      }
      // info legacy：不发恢复 RPC
    } catch (error) {
      // info sid 失效：清除并重建（禁止静默吞错）
      // info 生产恢复路径直连 conn.loadSession，错误为裸 Error（非 SessionResumeError），
      // info 故用统一判定兜住两种形态，否则会话失效会一路抛到前端导致启动无反应
      if (error instanceof SessionResumeError || isSessionNotFoundError(error, binding.acpSessionId)) {
        binding.acpSessionId = null;
        const init = await runtime.conn.newSession(binding.cwd);
        binding.acpSessionId = init.acpSessionId;
        this.emit(runtime, {
          lifecycle: {
            kind: 'state_change',
            state: 'active',
            errorKind: 'session_expired',
            message: 'CLI 会话已失效，已重建',
          },
        });
        await this.reconcileConfig(runtime, init.modes.map((m) => m.id), init.currentModeId ?? null, init.currentModelId ?? null);
        acpServiceTimingLog(`resume:rebuild ${binding.threadId}`, `+${Date.now() - resumeStartedAt}ms`);
        return;
      }
      throw error;
    }
    acpServiceTimingLog(`resume:${runtime.preset.resumeKind ?? 'legacy'} ${binding.threadId}`, `+${Date.now() - resumeStartedAt}ms`);
  }

  // info 配置对账：desired（binding）vs observed（CLI 上报）→ 最小幂等下发（best-effort，不阻塞恢复）
  private async reconcileConfig(
    runtime: SessionRuntime,
    availableModes: string[],
    observedMode: string | null,
    observedModel: string | null,
  ): Promise<void> {
    const ops = planReconcile(
      { model: runtime.binding.model, mode: runtime.binding.mode },
      { model: observedModel, mode: observedMode },
      availableModes,
      undefined,
      { cliId: runtime.binding.cliId },
    );
    for (const op of ops) {
      try {
        await runtime.conn.setConfigOption?.(op.kind === 'setMode' ? 'mode' : 'model', op.value);
      } catch {
        // info 对账失败不阻塞恢复（best-effort）
      }
    }
  }

  // info LRU 挂起：选最久空闲、非回合中、无挂起权限的会话执行挂起
  private async tryEvict(incomingThreadId: string): Promise<boolean> {
    const candidates = [...this.sessions.entries()]
      .filter(
        ([tid, s]) =>
          tid !== incomingThreadId &&
          !s.turnActive &&
          !s.recovering &&
          s.state === 'active' &&
          // info 等待用户审批的会话不得被 LRU 驱逐（否则审批卡随进程被杀直接消失）
          this.permissionRouter.listPending(tid).length === 0,
      )
      .sort((a, b) => a[1].lastActivityAt - b[1].lastActivityAt);
    for (const [, runtime] of candidates) {
      // info 挂起：交控制器强制挂起（杀进程、保留 binding/sid、渲染层徽标变 dormant）
      await runtime.suspend.forceSuspend();
      return true;
    }
    return false;
  }

  // info 发送消息：dormant 先唤醒；回合中入队；空闲直发（prelude 首轮注入）
  async prompt(threadId: string, blocks: AcpPromptBlock[]): Promise<{ queued: boolean }> {
    const runtime = this.sessions.get(threadId);
    if (!runtime) {
      throw new AcpServiceError('unknown', `no acp session for thread ${threadId}`);
    }
    this.bumpTurnActivity(runtime);
    // info [acp-timing] 临时插桩：prompt 入口状态快照
    acpServiceTimingLog(`prompt:enter ${threadId}`, `state=${runtime.state} turnActive=${runtime.turnActive}`);
    // info dormant：唤醒（重连 + resume + gen+1）后直发
    if (runtime.state === 'dormant') {
      // info [acp-timing] 临时插桩：dormant 唤醒全链计时（spawn+initialize+resume）
      const wakeStartedAt = Date.now();
      runtime.binding.gen += 1;
      runtime.conn = await this.buildConnection(runtime);
      runtime.authMethods = (await runtime.conn.initialize()).authMethods;
      await this.resumeAfterReconnect(runtime);
      acpServiceTimingLog(`prompt:dormant-wake ${threadId}`, `+${Date.now() - wakeStartedAt}ms`);
      this.emitState(runtime, 'active');
      runtime.suspend.markActive();
      // info T20：gen+1/sid 变更回写持久化层
      this.persistBinding(runtime);
    }
    // info 回合中：入队（turnEnd 自动续发）
    if (runtime.turnActive) {
      this.queueSeq += 1;
      runtime.queue.push({
        id: `q${this.queueSeq}`,
        text: blocks.map((b) => (b.type === 'text' ? b.text : '[图片]')).join('\n'),
      });
      // info [acp-timing] 临时插桩：回合中入队（用户侧表现为发送后无反应）
      acpServiceTimingLog(`prompt:queued ${threadId}`, `queueDepth=${runtime.queue.length}`);
      this.emit(runtime, { lifecycle: { kind: 'queue_sync', items: [...runtime.queue] } });
      return { queued: true };
    }
    // info 直发（prelude 注入首轮）
    const directStartedAt = Date.now();
    await this.sendPromptInternal(runtime, blocks);
    acpServiceTimingLog(`prompt:direct ${threadId}`, `+${Date.now() - directStartedAt}ms`);
    return { queued: false };
  }

  // info 实际发送：prelude 注入 + turnActive 管理 + turnEnd 落库/续发/收敛
  private async sendPromptInternal(runtime: SessionRuntime, blocks: AcpPromptBlock[]): Promise<void> {
    runtime.turnActive = true;
    runtime.turnStartedAt = this.now();
    runtime.turnStalledWarned = false;
    runtime.lastActivityAt = runtime.turnStartedAt;
    runtime.suspend.notifyTurnStart();
    runtime.turnAssistantText = '';
    // info 回合看门狗：长时间无任何事件 → 告警 → 自动中止（防永久等待）
    this.armTurnWatchdog(runtime);
    const sendBlocks = [...blocks];
    // info prelude：首条 prompt 前注入 preset_context + skill index（子开关由上层 config 控制，此处默认注入）
    if (runtime.pendingPrelude) {
      runtime.pendingPrelude = false;
      // info [acp-timing] 临时插桩：prelude 工作区上下文读取计时
      const preludeStartedAt = Date.now();
      try {
        const ctx = await this.deps.readWorkspaceContext(runtime.binding.cwd);
        const prelude = `当前工作区：${ctx.workspace}\n项目规范摘要：${ctx.agentsDigest}\n可用技能：${ctx.skillIndex}`;
        sendBlocks.unshift({ type: 'text', text: prelude });
      } catch {
        // info 上下文读取失败不阻塞发送
      }
      acpServiceTimingLog(`prompt:prelude-read ${runtime.binding.threadId}`, `+${Date.now() - preludeStartedAt}ms`);
      // info T47：换绑交接摘要注入（仅换绑后首轮，注入后清空）
      if (runtime.handoffSummary) {
        sendBlocks.unshift({ type: 'text', text: runtime.handoffSummary });
        runtime.handoffSummary = null;
      }
    }
    try {
      const result = await runtime.conn.sendPrompt(runtime.binding.threadId, sendBlocks);
      void result;
      // info 回合结束：正文落库 + turn_finished 推送 + 队列续发（统一收敛，防重复）
      this.settleTurn(runtime, undefined, { drainQueue: true });
    } catch (error) {
      // info 取消/异常同样收敛：部分正文落库 + turn_finished（携带错误信息）——渲染层等待态不滞留
      // info 不续发队列：错误后连接可能已失效，队列保留待重试/重启后恢复
      this.settleTurn(runtime, error instanceof Error ? error.message : String(error), { drainQueue: false });
      this.evictOnError(runtime, error);
      throw error;
    }
  }

  // info 回合终结收敛：正文落库（onTurnFinished 回调）+ turn_finished 事件（渲染层恢复历史/收敛等待态）
  private finishTurnInternal(runtime: SessionRuntime, error?: string): void {
    runtime.suspend.notifyTurnEnd();
    // info 用量增量入账（回合边界；失败/取消同样按已消耗量记账）
    this.accountUsage(runtime);
    const text = runtime.turnAssistantText;
    runtime.turnAssistantText = '';
    try {
      this.deps.onTurnFinished?.(runtime.binding.threadId, text, runtime.binding.cliId);
    } catch {
      // info 落库失败不阻塞回合终结事件
    }
    this.emit(runtime, { lifecycle: { kind: 'turn_finished', ...(error ? { error } : {}) } });
  }

  // info 用户 stop：cancel + 权限 cancelAll + 3s 未终结升级 kill（kill 升级走 handleExit 补偿）
  stopTurn(threadId: string): void {
    const runtime = this.sessions.get(threadId);
    if (!runtime) {
      return;
    }
    runtime.userStopped = true;
    // info T28：挂起权限随 stop 全部取消（防 CLI 卡死后权限滞留 30min 超时）
    this.permissionRouter.cancelAll(threadId);
    try {
      runtime.conn.cancel();
    } catch {
      // info cancel 失败仍走 kill 升级
    }
    // info 3s 后若仍在回合中（cancel 无响应）则 kill，并兜底强制收敛（不强依赖 exit 事件）
    setTimeout(() => {
      if (!runtime.turnActive) {
        runtime.userStopped = false;
        return;
      }
      void (async () => {
        try {
          await runtime.conn.kill();
        } catch {
          // info kill 失败仍强制收敛
        }
        this.settleTurn(runtime, '已停止生成', {
          drainQueue: runtime.state === 'active' && !runtime.recovering,
        });
      })();
    }, this.turnStopKillDelayMs);
  }

  // info 权限应答（epoch 校验在路由器内完成；false=已过期或不存在，渲染层据此提示刷新）
  answerPermission(threadId: string, toolCallId: string, optionId: string, epoch: number): boolean {
    return this.permissionRouter.confirm(threadId, toolCallId, optionId, epoch);
  }

  // info 拉取挂起权限（切回会话恢复卡片）
  listPendingPermissions(threadId: string): PendingPermission[] {
    return this.permissionRouter.listPending(threadId);
  }

  // info 配置设置（模型/模式/YOLO 开关；model/mode 经 set_config_option 下发 CLI，变更回推 config_sync 同步渲染层）
  async setConfig(
    threadId: string,
    patch: { model?: string; mode?: string; yoloAutoAnswer?: boolean; configId?: string; value?: string },
  ): Promise<void> {
    const runtime = this.sessions.get(threadId);
    if (!runtime) {
      throw new AcpServiceError('unknown', `no acp session for thread ${threadId}`);
    }
    // info 变更检测（有任一变更才回推事件，避免无谓广播）
    let changed = false;
    if (patch.yoloAutoAnswer !== undefined) {
      // info YOLO 门控：preset 不支持时拒绝开启（防 CLI 无权限模型时静默放行）
      if (patch.yoloAutoAnswer && !runtime.preset.supportsYolo) {
        throw new AcpServiceError('unknown', `CLI ${runtime.binding.cliId} 不支持 YOLO 自动应答`);
      }
      if (runtime.binding.yoloAutoAnswer !== patch.yoloAutoAnswer) {
        runtime.binding.yoloAutoAnswer = patch.yoloAutoAnswer;
        changed = true;
      }
    }
    // info T29 实测回填：model/mode 切换下发 CLI（session/set_config_option；失败包装错误由渲染层三态确认收敛）
    // info dormant 会话无连接，仅记 binding（唤醒后由 reconcile 对账下发）
    // info 'default'/空值语义：代表恢复 CLI 自身默认（显式下发会被 adapter 解析为内置模型而非用户配置默认），跳过下发并清空 binding
    const modelValue =
      patch.model !== undefined && patch.model !== '' && patch.model !== 'default' ? patch.model : null;
    try {
      if (modelValue !== null && runtime.state !== 'dormant') {
        await runtime.conn.setConfigOption?.('model', modelValue);
      }
      if (patch.mode !== undefined && runtime.state !== 'dormant') {
        await runtime.conn.setConfigOption?.('mode', patch.mode);
      }
      // info 通用配置项下发（T24：thought_level 等任意 configId；重连/dormant 由 reconcile 对账）
      if (patch.configId !== undefined && patch.value !== undefined && runtime.state !== 'dormant') {
        await runtime.conn.setConfigOption?.(patch.configId, patch.value);
      }
    } catch (error) {
      throw new AcpServiceError('unknown', `配置下发失败: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (patch.model !== undefined) {
      // info 具体模型记录；default/空清空回到未选态（CLI 默认生效）
      runtime.binding.model = modelValue;
      changed = true;
    }
    if (patch.mode !== undefined) {
      runtime.binding.mode = patch.mode;
      changed = true;
    }
    // info T26：YOLO 变更回推 config_sync（渲染层开关展示收敛；model/mode 由渲染层三态确认路径自行管理）
    if (changed) {
      this.emit(runtime, {
        update: {
          kind: 'config_sync',
          ...(runtime.binding.model ? { model: runtime.binding.model } : {}),
          ...(runtime.binding.mode ? { mode: runtime.binding.mode } : {}),
          yoloAutoAnswer: Boolean(runtime.binding.yoloAutoAnswer),
        },
      });
    }
    // info T20：配置变更回写持久化层
    this.persistBinding(runtime);
  }

  // info 手动唤醒 dormant 会话
  async wake(threadId: string): Promise<void> {
    const runtime = this.sessions.get(threadId);
    if (!runtime || runtime.state !== 'dormant') {
      return;
    }
    // info 防御：唤醒前收敛遗留回合态（否则新消息会静默入队）
    this.settleTurn(runtime, undefined, { drainQueue: false });
    runtime.binding.gen += 1;
    runtime.conn = await this.buildConnection(runtime);
    runtime.authMethods = (await runtime.conn.initialize()).authMethods;
    await this.resumeAfterReconnect(runtime);
    this.emitState(runtime, 'active');
    runtime.suspend.markActive();
    // info T20：gen+1/sid 变更回写持久化层
    this.persistBinding(runtime);
    // info 唤醒后补发挂起期间排队的消息
    this.drainQueue(runtime);
  }

  // info 运行时重启（T30）：无论当前状态，杀旧连接后按唤醒链路重建（gen+1 使旧事件失效）
  async restart(threadId: string): Promise<void> {
    const runtime = this.sessions.get(threadId);
    if (!runtime) {
      return;
    }
    // info 关键：先收敛在途回合（保留队列），否则 turnActive 残留会把后续消息静默入队
    this.settleTurn(runtime, '会话重启，当前回合已中止', { drainQueue: false });
    try {
      await runtime.conn.kill();
    } catch {
      // info 旧连接已死不影响重建
    }
    runtime.state = 'recovering';
    this.emitState(runtime, 'recovering');
    runtime.binding.gen += 1;
    runtime.conn = await this.buildConnection(runtime);
    runtime.authMethods = (await runtime.conn.initialize()).authMethods;
    await this.resumeAfterReconnect(runtime);
    this.emitState(runtime, 'active');
    runtime.suspend.markActive();
    this.persistBinding(runtime);
    // info 重启后补发排队消息
    this.drainQueue(runtime);
  }

  // info 认证（T14/T29）：按 auth_methods 的 id 触发 session/authenticate
  async authenticate(threadId: string, methodId: string): Promise<void> {
    const runtime = this.sessions.get(threadId);
    if (!runtime) {
      throw new AcpServiceError('unknown', `no acp session for thread ${threadId}`);
    }
    await runtime.conn.authenticate?.(methodId);
  }

  // info 分叉会话（T19）：以当前 sid 派生新会话（session/fork）
  async forkSession(threadId: string): Promise<{ acpSessionId: string }> {
    const runtime = this.sessions.get(threadId);
    if (!runtime) {
      throw new AcpServiceError('unknown', `no acp session for thread ${threadId}`);
    }
    const sid = runtime.binding.acpSessionId;
    if (!sid || !runtime.conn.forkSession) {
      throw new AcpServiceError('unknown', 'session fork not supported');
    }
    return runtime.conn.forkSession(sid, runtime.binding.cwd);
  }

  // info 会话列举（T20）：session/list
  async listSessions(threadId: string): Promise<unknown> {
    const runtime = this.sessions.get(threadId);
    if (!runtime || !runtime.conn.listSessions) {
      throw new AcpServiceError('unknown', 'session list not supported');
    }
    return runtime.conn.listSessions();
  }

  // info 扩展请求（T20）：ext_request 透传 method/params
  async extRequest(threadId: string, method: string, params: unknown): Promise<unknown> {
    const runtime = this.sessions.get(threadId);
    if (!runtime || !runtime.conn.extRequest) {
      throw new AcpServiceError('unknown', 'ext request not supported');
    }
    return runtime.conn.extRequest(method, params);
  }

  // info ensure 语义启动：无会话新建；dormant 唤醒；connecting/active 等存活态直接返回现状 init 快照。
  // info 唤醒/存活分支的 init 由 binding + 快照合成（resume 不重拉 configOptions，渲染层配置走 store 合并）；
  // info error 态视为残留（close 后重建）。并发上限与新建同门禁。
  async ensureSession(threadId: string, cliId: CodeCli, cwd?: string): Promise<AcpSessionInit> {
    const runtime = this.sessions.get(threadId);
    if (runtime) {
      if (runtime.binding.cliId !== cliId) {
        // info T46 换绑：关闭旧会话（杀进程/清 sid/清权限）后以新 cliId 重建
        // info T47：换绑前取旧会话摘要，重建后注入新会话首 prompt prelude
        let handoff: string | null = null;
        try {
          const raw = (await this.deps.readHandoffSummary?.(threadId)) ?? null;
          // info T49/Q9：摘要滑窗截断（保留尾部）
          handoff = raw ? raw.slice(-HANDOFF_SUMMARY_MAX_CHARS) : null;
        } catch {
          handoff = null;
        }
        // info 换绑保留未发送队列（防卡死/换绑时用户排队消息丢失）
        const preservedQueue = [...runtime.queue];
        await this.closeSession(threadId);
        const init = await this.startSession(threadId, cliId, cwd);
        const next = this.sessions.get(threadId);
        if (next) {
          next.handoffSummary = handoff;
          next.queue = preservedQueue;
          this.drainQueue(next);
        }
        return init;
      }
      if (runtime.state === 'error') {
        // info error 残留：关闭后走新建；保留未发送队列并在重建后补发
        const preservedQueue = [...runtime.queue];
        await this.closeSession(threadId);
        const init = await this.startSession(threadId, cliId, cwd);
        const next = this.sessions.get(threadId);
        if (next) {
          next.queue = preservedQueue;
          this.drainQueue(next);
        }
        return init;
      }
      if (runtime.state === 'dormant') {
        await this.wake(threadId);
        const next = this.sessions.get(threadId);
        // info 唤醒后按现状返回合成 init（不可再走 startSession，否则重复建会话）
        return next ? this.foldSessionInitFromRuntime(next) : this.startSession(threadId, cliId, cwd);
      }
      // info connecting/active/suspending：会话存活，直接返回合成 init（幂等）
      return this.foldSessionInitFromRuntime(runtime);
    }
    return this.startSession(threadId, cliId, cwd);
  }

  // info 从 runtime 合成会话初始化快照（ensure 幂等返回用：sid/model/mode 取 binding 现值，配置项列表留空由渲染层 store 合并）
  private foldSessionInitFromRuntime(runtime: SessionRuntime): AcpSessionInit {
    return {
      acpSessionId: runtime.binding.acpSessionId ?? '',
      models: [],
      ...(runtime.binding.model ? { currentModelId: runtime.binding.model } : {}),
      modes: [],
      ...(runtime.binding.mode ? { currentModeId: runtime.binding.mode } : {}),
      configOptions: [],
      authMethods: runtime.authMethods ?? [],
    };
  }

  // info 登记 elicitation 表单请求（超时自动提交当前值；无变更则取消）
  private enqueueElicitation(
    runtime: SessionRuntime,
    request: AcpElicitationRequest,
    respond: AcpElicitationRespond,
  ): void {
    const threadId = runtime.binding.threadId;
    const now = this.deps.now?.() ?? Date.now();
    const timeoutMs =
      typeof request.timeoutMs === 'number' && request.timeoutMs > 0 ? request.timeoutMs : this.elicitationTimeoutMs;
    const pending: PendingElicitation = {
      requestId: request.requestId,
      form: request.form,
      initialValues: request.initialValues,
      createdAt: now,
      deadline: now + timeoutMs,
    };
    const byRequest = this.elicitations.get(threadId) ?? new Map<string, PendingElicitationState>();
    // info 同 requestId 重复到达：先取消旧表单（防重复卡片/旧应答迟到覆盖）
    if (byRequest.has(request.requestId)) {
      this.settleElicitation(threadId, request.requestId, 'cancel', undefined, false);
    }
    const timer = setTimeout(() => {
      this.settleElicitation(threadId, request.requestId, 'accept', undefined, true);
    }, timeoutMs);
    timer.unref?.();
    byRequest.set(request.requestId, {
      pending,
      respond,
      timer,
      currentValues: { ...request.initialValues },
    });
    this.elicitations.set(threadId, byRequest);
    this.bumpTurnActivity(runtime);
    this.emit(runtime, { lifecycle: { kind: 'elicitation_pending', list: this.listElicitations(threadId) } });
  }

  // info 列出线程待填写 elicitation（快照/事件共用）
  private listElicitations(threadId: string): PendingElicitation[] {
    const byRequest = this.elicitations.get(threadId);
    if (!byRequest) {
      return [];
    }
    return [...byRequest.values()].map((state) => state.pending);
  }

  // info 更新表单当前值（渲染层输入变化时调用；超时按当前值提交）
  updateElicitationValues(
    threadId: string,
    requestId: string,
    values: Record<string, AcpElicitationValue>,
  ): boolean {
    const state = this.elicitations.get(threadId)?.get(requestId);
    if (!state) {
      return false;
    }
    state.currentValues = { ...values };
    return true;
  }

  // info 用户提交 elicitation（接受/拒绝/取消）
  respondElicitation(
    threadId: string,
    requestId: string,
    action: AcpElicitationAction,
    content?: Record<string, AcpElicitationValue>,
  ): boolean {
    return this.settleElicitation(threadId, requestId, action, content, false);
  }

  // info 收敛 elicitation：回写宿主 + 清理定时器 + 关闭渲染层卡片
  private settleElicitation(
    threadId: string,
    requestId: string,
    action: AcpElicitationAction,
    content: Record<string, AcpElicitationValue> | undefined,
    timedOut: boolean,
  ): boolean {
    const byRequest = this.elicitations.get(threadId);
    const state = byRequest?.get(requestId);
    if (!byRequest || !state) {
      return false;
    }
    byRequest.delete(requestId);
    if (byRequest.size === 0) {
      this.elicitations.delete(threadId);
    }
    if (state.timer) {
      clearTimeout(state.timer);
    }
    const response = buildElicitationResponse({
      initial: state.pending.initialValues,
      current: content ?? state.currentValues,
      action,
      timedOut,
    });
    try {
      state.respond(response);
    } catch {
      // info 连接已关闭：忽略回写失败
    }
    const runtime = this.sessions.get(threadId);
    if (runtime) {
      this.emit(runtime, { lifecycle: { kind: 'elicitation_closed', requestId } });
    }
    return true;
  }

  // info 会话关闭/退出：取消全部待填写表单（防渲染层滞留永久卡片）
  private cancelElicitations(threadId: string, action: AcpElicitationAction = 'cancel'): void {
    const byRequest = this.elicitations.get(threadId);
    if (!byRequest) {
      return;
    }
    for (const requestId of [...byRequest.keys()]) {
      this.settleElicitation(threadId, requestId, action, undefined, false);
    }
  }

  // info 关闭会话（killOnDrop）
  async closeSession(threadId: string): Promise<void> {
    const runtime = this.sessions.get(threadId);
    if (!runtime) {
      return;
    }
    this.sessions.delete(threadId);
    // info 关闭前清理回合看门狗 + 复位回合态（防定时器在删除后仍触发）
    this.clearTurnWatchdog(runtime);
    runtime.turnActive = false;
    // info 挂起权限随会话关闭全部取消（respond null → 渲染层卡片收敛）
    this.permissionRouter.cancelAll(threadId);
    // info 待填写 elicitation 随会话关闭全部取消（防宿主/渲染层永久等待）
    this.cancelElicitations(threadId);
    try {
      await runtime.conn.kill();
    } catch {
      // info 已退出：忽略
    }
  }

  /**
   * 删除当前 ACP 会话（/session delete）
   * - 关闭子进程、取消权限/elicitation/队列，不创建后继会话（下一条 prompt 走 ensureSession 懒创建）
   * - 幂等：无会话时仍返回 true（调用方按成功处理，不产生空壳）
   * @param threadId 线程 id
   */
  async deleteSession(threadId: string): Promise<boolean> {
    const runtime = this.sessions.get(threadId);
    if (runtime) {
      this.queueClear(threadId);
      this.emit(runtime, { lifecycle: { kind: 'session_deleted' } });
    }
    await this.closeSession(threadId);
    return true;
  }

  // info 队列管理
  queueEdit(threadId: string, queueId: string, text: string): void {
    const runtime = this.sessions.get(threadId);
    const item = runtime?.queue.find((q) => q.id === queueId);
    if (runtime && item) {
      item.text = text;
      // info 队列变更必须广播（否则渲染层队列栏停留在旧内容）
      this.emit(runtime, { lifecycle: { kind: 'queue_sync', items: [...runtime.queue] } });
    }
  }

  // info 队列删除
  queueRemove(threadId: string, queueId: string): void {
    const runtime = this.sessions.get(threadId);
    if (runtime) {
      runtime.queue = runtime.queue.filter((q) => q.id !== queueId);
      this.emit(runtime, { lifecycle: { kind: 'queue_sync', items: [...runtime.queue] } });
    }
  }

  // info 队列清空
  queueClear(threadId: string): void {
    const runtime = this.sessions.get(threadId);
    if (runtime) {
      runtime.queue = [];
      this.emit(runtime, { lifecycle: { kind: 'queue_sync', items: [...runtime.queue] } });
    }
  }

  // info 读取队列快照
  getQueue(threadId: string): { id: string; text: string }[] {
    return [...(this.sessions.get(threadId)?.queue ?? [])];
  }

  // info 状态快照（T24：渲染层重载重建数据源；T26 含 YOLO 门控与开关态；无会话 null）
  getSnapshot(threadId: string): {
    state: AcpSessionState;
    gen: number;
    turnActive: boolean;
    lastEventAt: number;
    turnStartedAt: number;
    turnIdleTimeoutMs: number;
    queue: { id: string; text: string }[];
    pendingPermissions: PendingPermission[];
    pendingElicitations: PendingElicitation[];
    supportsYolo: boolean;
    yoloAutoAnswer: boolean;
    authMethods: unknown[];
    usage: {
      used?: number;
      total?: number;
      inputTokens: number;
      outputTokens: number;
      cacheReadTokens: number;
      cacheWriteTokens: number;
      costAmount?: number;
      costCurrency?: string;
    } | null;
  } | null {
    const runtime = this.sessions.get(threadId);
    if (!runtime) {
      return null;
    }
    // info 合并子代理树后的成本（父报告重合部分只计一次）
    const usageCost = runtime.usage ? this.combinedUsageCost(runtime) : undefined;
    return {
      state: runtime.state,
      gen: runtime.binding.gen,
      turnActive: runtime.turnActive,
      // info lastEventAt=最近活动时间（回合 update/终止/唤醒均刷新），供渲染层超时防御
      lastEventAt: runtime.lastActivityAt,
      turnStartedAt: runtime.turnStartedAt,
      turnIdleTimeoutMs: this.turnIdleTimeoutMs,
      queue: [...runtime.queue],
      pendingPermissions: this.permissionRouter.listPending(threadId),
      pendingElicitations: this.listElicitations(threadId),
      // info YOLO 门控 + 当前开关态（T26 渲染层开关数据源）
      supportsYolo: Boolean(runtime.preset.supportsYolo),
      yoloAutoAnswer: Boolean(runtime.binding.yoloAutoAnswer),
      // info T29：鉴权方法（auth 卡数据源）
      authMethods: runtime.authMethods ?? [],
      // info 用量/成本回读（重载后由持久化快照恢复；成本含真实子代理树）
      usage: runtime.usage
        ? {
            ...(runtime.usage.contextUsed !== undefined ? { used: runtime.usage.contextUsed } : {}),
            ...(runtime.usage.contextWindow !== undefined ? { total: runtime.usage.contextWindow } : {}),
            inputTokens: runtime.usage.inputTokens,
            outputTokens: runtime.usage.outputTokens,
            cacheReadTokens: runtime.usage.cacheReadTokens,
            cacheWriteTokens: runtime.usage.cacheWriteTokens,
            ...(usageCost ? { costAmount: usageCost.amount, costCurrency: usageCost.currency } : {}),
          }
        : null,
    };
  }

  // info 空闲扫描：满足门禁的会话执行挂起
  private async scanIdle(): Promise<void> {
    const now = this.deps.now?.() ?? Date.now();
    for (const runtime of this.sessions.values()) {
      // info 门禁与空闲判定交由挂起控制器（回合中/非 active/待权限/恢复中不挂起）
      await runtime.suspend.tick(now);
    }
  }

  // info 是否挂起态
  private isDormant(runtime: SessionRuntime): boolean {
    return runtime.state === 'dormant' || runtime.state === 'suspending';
  }

  // info 释放：关闭全部会话 + 清定时器（幂等）
  async dispose(): Promise<void> {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    if (this.idleTimer) {
      clearInterval(this.idleTimer);
      this.idleTimer = null;
    }
    for (const [threadId, runtime] of this.sessions.entries()) {
      // info 挂起权限随服务释放全部取消 + 清理回合看门狗
      this.clearTurnWatchdog(runtime);
      runtime.turnActive = false;
      this.permissionRouter.cancelAll(threadId);
      this.cancelElicitations(threadId);
      try {
        await runtime.conn.kill();
      } catch {
        // info 已退出：忽略
      }
    }
    this.sessions.clear();
  }
}
