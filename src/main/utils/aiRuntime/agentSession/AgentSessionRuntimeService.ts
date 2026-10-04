// info Agent Session 运行时服务
// info 管理 agent session 的完整生命周期：
// info   - 轮次管理（beginTurn / markTurnTerminal / enqueueUserMessage）
// info   - 连接生命周期（primeConnection / releaseIdleConnection）
// info   - A1a+A2 滚动（steer 注入后的消息分割）
// info   - 空闲超时自动清理
// info   - 定时会话文件清扫
// info
// info   - 去掉 DI 装饰器/BaseService，改为普通类单例
// info   - 去掉 OTel 跨度追踪，保留日志追踪
// info   - 去掉持久化监听器（PersistenceListener），简化消息处理
// info   - 使用 ClaudeCodeRuntimeDriver 的 send/redirect 实现 steer 机制
// info   - 通过 sessionFileSweep 集成文件清理

import { aiLogger } from '../../logger';
import type { UIMessageChunk } from 'ai';
import { runtimeDriverRegistry } from '../runtimes/registry';
import { registerRuntimeDrivers } from '../runtimes/registerDrivers';
import { resolveSubagentPermissionMode } from './subagentPermissionMode';
import {
  removeSteerHolder,
  type AgentRuntimeUserInput,
  type RuntimeEventExt,
} from '../runtimes/claudeCode/types';
import { toolApprovalRegistry } from '../runtimes/claudeCode/ToolApprovalRegistry';
import type {
  AgentRuntimeDriverInstance,
  AgentRuntimeConnectContext,
} from '../runtimes/types';
import { cleanupSession } from '../runtimes/claudeCode/queryOptions';
import {
  sweepClaudeSessionFiles,
  SWEEP_INTERVAL_MS,
  type AgentSessionLiveIndex,
} from '../runtimes/claudeCode/sessionFileSweep';
import {
  buildAgentSessionTopicId,
  isAgentSessionTopic,
  extractAgentSessionId,
} from './topic';
import { AgentSessionSqliteBackend, getAgentSessionMessageService } from './persistence/AgentSessionSqliteBackend';
import type {
  PersistenceBackend,
  AgentSessionMessageEntity,
} from './persistence/AgentSessionMessageBackend';
import { PersistenceListener } from './listeners/PersistenceListener';
import type { McpServerConfig } from '../mcp/types';
import { getStreamManager } from '../core/stream';
import { convertUIMessageChunkToChatChunk } from '../core/stream/chunkConverter';
import {
  startAiChildTurnSpan,
  deriveRootSpanId,
  getNodeTraceService,
} from '../observability';
import type {
  AiTurnTraceHandle,
  AgentRuntimeTraceContext,
} from '../observability';

// info OTel span 追踪接口
// info 用于在关键操作中记录追踪信息
// info 如果 OTel SDK 未安装，则降级为日志追踪
interface OtelSpan {
  setAttribute(key: string, value: string | number | boolean): void;
  addEvent(name: string, attributes?: Record<string, unknown>): void;
  end(): void;
}

// info Trace 刷新监听器接口
// info 在轮次结束时触发，用于刷新 trace 数据
// info 注意：此接口与 core/stream/listeners/TraceFlushListener 流监听器同名但职责不同，
// info 前者桥接 runtime 轮次终态，后者监听流终态自动 flush span
interface TraceFlushListener {
  onTurnComplete?(sessionId: string, turnId: string): void;
  onError?(sessionId: string, turnId: string, error: unknown): void;
}

// info AgentSessionRuntimeTerminalListener
// info 桥接 stream manager 和 runtime
// info 当轮次完成/暂停/错误时，触发 markTurnTerminal
export interface AgentSessionRuntimeTerminalListener {
  // info 轮次完成
  onTurnComplete(sessionId: string, turnId: string): void;
  // info 轮次暂停（steer 注入）
  onTurnPaused(sessionId: string, turnId: string): void;
  // info 轮次错误
  onTurnError(sessionId: string, turnId: string, error: unknown): void;
}

const logger = aiLogger;

// info 默认空闲 TTL（5 分钟）
const DEFAULT_IDLE_TTL_MS = 5 * 60 * 1000;

// info ============ 类型定义 ============

// info 运行时状态
export type AgentSessionRuntimeStatus = 'active' | 'idle';

// info 终端状态
export type AgentSessionRuntimeTerminalStatus = 'success' | 'paused' | 'error';

// info 开始轮次的输入参数
export interface BeginAgentSessionTurnInput {
  sessionId: string;
  topicId: string;
  agentId: string;
  agentType: string;
  userMessage: string;
  headless?: boolean;
  /** 容器级 trace ID（由调用方通过 ensureTraceId 生成并传入） */
  traceId?: string;
}

// info 运行时入口
export interface AgentSessionRuntimeEntry {
  sessionId: string;
  topicId: string;
  agentId: string;
  agentType: string;
  status: AgentSessionRuntimeStatus;
  pendingTurns: Array<{ message: string }>;
  // info 技能白名单（skill 名列表，注入 Claude Code SDK）
  skills?: string[];
  // info 参考项目路径(cwd,来自 $ workspace token,限制 Claude Code 执行范围)
  cwd?: string;
  driver: AgentRuntimeDriverInstance | null;
  /** 实际运行时连接（驱动实例） */
  connection: AgentRuntimeDriverInstance | null;
  /** 连接事件循环 promise */
  connectionLoop: Promise<void> | null;
  /** 共享连接 promise（防止并发重入） */
  connecting: Promise<boolean> | null;
  currentTurn: AgentSessionTurn | null;
  lastResumeToken: string | undefined;
  lastTerminalStatus: AgentSessionRuntimeTerminalStatus | undefined;
  idleTimer: ReturnType<typeof setTimeout> | undefined;
  steerMessageIds: Set<string> | undefined;
  headlessMessageIds: Set<string> | undefined;
  rolling: boolean | undefined;
  rollBuffer: UIMessageChunk[] | undefined;
  rollSteerInputs: AgentRuntimeUserInput[] | undefined;
  /** 是否在滚动期间保持 headless 模式 */
  rollHeadless: boolean | undefined;
  /** 是否正在启动下一个轮次 */
  startingNextTurn: boolean | undefined;
  /** 是否正在上下文压缩中 */
  compacting: boolean | undefined;
  /** 容器级 OTel trace id */
  sessionTraceId: string | undefined;
  /** 当前轮次的 trace 句柄 */
  currentTurnTrace: AiTurnTraceHandle | undefined;
  /** 当前 assistant 消息 ID */
  assistantMessageId: string | undefined;
  /** 累积的 assistant 消息文本内容 */
  assistantMessageContent: string | undefined;
  /** 持久化后端 */
  persistenceBackend: PersistenceBackend | undefined;
  // 语义时间追踪
  firstTextAt: number | undefined;
  reasoningStartedAt: number | undefined;
  reasoningEndedAt: number | undefined;
  toolCallStartedAt: number | undefined;
  toolCallEndedAt: number | undefined;
  streamingStartedAt: number | undefined;
  /** Trace 刷新监听器 */
  traceFlushListener: TraceFlushListener | undefined;
  /** PersistenceListener 实例 */
  persistenceListener: PersistenceListener | undefined;
  /** 终端监听器 */
  terminalListener: AgentSessionRuntimeTerminalListener | undefined;
  /** 连接目标（用于模型 pinning） */
  connectionTarget: ConnectionTarget | undefined;
}

// info 轮次信息
export interface AgentSessionTurn {
  turnId: string;
  userMessage: string;
  admitted: boolean;
  terminalStatus: AgentSessionRuntimeTerminalStatus | undefined;
  activeToolIds: Set<string>;
  headless: boolean | undefined;
}

// info 运行时快照
export interface AgentSessionRuntimeSnapshot {
  sessionId: string;
  topicId: string | undefined;
  status: AgentSessionRuntimeStatus;
  pendingMessageCount: number;
  lastTerminalStatus: AgentSessionRuntimeTerminalStatus | undefined;
  resumeToken: string | undefined;
  activeToolCount: number;
  assistantMessageId: string | undefined;
  compacting: boolean | undefined;
}

// info 连接目标
// info 用于模型 pinning，确保连接与正确的模型/提供商绑定
export interface ConnectionTarget {
  agentId: string;
  agentType: string;
  modelId: string | undefined;
  // 标签数组，用于比较
  tags: string[];
}

// info P2-E: 快照中的模型信息
// info 用于对账冻结快照中的模型与当前模型是否一致
export interface SnapshotModel {
  // info 模型 ID
  modelId: string | undefined;
  // info 模型名称
  modelName?: string;
}

// info P2-E: 对账快照模型与当前模型
// info 启动时检查冻结快照中的模型与当前模型是否一致
// info 如果模型变更，返回更新后的快照；如果一致，返回原快照
// info 确保恢复会话时使用正确的模型
export function reconcileSnapshotModel(
  snapshot: SnapshotModel | undefined,
  currentModelId: string | undefined,
  currentModelName?: string,
): SnapshotModel | undefined {
  // info 快照不存在时返回 undefined
  if (!snapshot) return undefined;

  // info 模型一致，无需更新
  if (snapshot.modelId === currentModelId) return snapshot;

  // info 模型变更，更新快照中的 modelId/modelName
  return {
    modelId: currentModelId,
    modelName: currentModelName ?? currentModelId,
  };
}

// info reconcile 协调结果类型
export type ReconcileResult =
  'current' | 'patched' | 'rebuild' | 'invalid' | 'failed';

// info reconcile 透传给 driver 的 SDK 选项类型
// info 此处使用宽松结构，仅约束热更新需要比较的字段，避免直接耦合 SDK Options 类型
export interface ClaudeCodeReconcileOptions {
  // info 模型 ID（用于 rebuild 签名比较）
  model?: string;
  // info 工作目录（用于 rebuild 签名比较）
  cwd?: string;
  // info 权限模式（用于工具策略热更新）
  permissionMode?: string;
  // info MCP 服务器配置（用于 rebuild 签名比较）
  mcpServers?: unknown;
  // info 其余字段透传（避免破坏 SDK Options 传递）
  [key: string]: unknown;
}

// info 比较两个连接目标是否相等
function connectionTargetEquals(
  a: ConnectionTarget | undefined,
  b: ConnectionTarget | undefined,
): boolean {
  if (!a || !b) return false;
  return (
    a.agentId === b.agentId &&
    a.agentType === b.agentType &&
    a.modelId === b.modelId
  );
}

// info 生成 UUID v4（兼容 Node.js 和浏览器环境）
function generateUUID(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID();
  }
  // info 降级实现：使用 Math.random 生成 UUID v4
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

// info 生成 32 位小写 hex traceId（兼容 Node.js 和浏览器环境）
function generateTraceId(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.getRandomValues === 'function'
  ) {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  // info 降级实现：使用 Math.random 生成 32 位 hex
  return Array.from({ length: 32 }, () =>
    Math.floor(Math.random() * 16).toString(16),
  ).join('');
}

// info ============ 服务层事件类型 ============

// info 服务层运行时事件类型（扩展驱动层事件）
export type ServiceRuntimeEventType =
  | 'chunk'
  | 'resume-token'
  | 'turn-complete'
  | 'steer-boundary'
  | 'steer-undelivered'
  | 'compaction-start'
  | 'compaction-complete'
  | 'compaction-error'
  | 'context-usage'
  | 'supported-commands'
  | 'error';

// info 服务层运行时事件
export interface ServiceRuntimeEvent {
  type: ServiceRuntimeEventType;
  chunk?: UIMessageChunk;
  token?: string;
  inputs?: AgentRuntimeUserInput[];
  error?: unknown;
  usage?: unknown;
  commands?: unknown[];
  trigger?: string;
}

// info ============ 异步事件队列 ============

// info 通用异步事件队列，支持 push/close 和 AsyncIterable 接口
// info 用于驱动事件流，支持生产者和消费者模式
class AsyncEventQueue<T> implements AsyncIterable<T> {
  private readonly items: T[] = [];
  private readonly waiters: Array<(result: IteratorResult<T>) => void> = [];
  private closed = false;

  push(item: T): void {
    if (this.closed) return;
    const waiter = this.waiters.shift();
    if (waiter) {
      waiter({ value: item, done: false });
      return;
    }
    this.items.push(item);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const waiter of this.waiters) {
      waiter({ value: undefined as T, done: true });
    }
    this.waiters.length = 0;
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: () => {
        const item = this.items.shift();
        if (item) return Promise.resolve({ value: item, done: false });
        if (this.closed)
          return Promise.resolve({ value: undefined as T, done: true });
        return new Promise<IteratorResult<T>>((resolve) => {
          this.waiters.push(resolve);
        });
      },
    };
  }
}

// info 单例引用
let instance: AgentSessionRuntimeService | null = null;

// info 获取 AgentSessionRuntimeService 单例
export function getAgentSessionRuntimeService(): AgentSessionRuntimeService {
  if (!instance) {
    instance = new AgentSessionRuntimeService();
  }
  return instance;
}

// info 重置单例（用于测试）
export function resetAgentSessionRuntimeService(): void {
  if (instance) {
    instance.dispose();
    instance = null;
  }
}

// info Agent Session 运行时服务
export class AgentSessionRuntimeService {
  private readonly entries = new Map<string, AgentSessionRuntimeEntry>();
  private sweepTimer: ReturnType<typeof setInterval> | null = null;

  // 注册 agent 更新回调
  // 当 agent 配置更新时，外部可以调用此回调来更新会话配置
  private onAgentUpdateCallbacks: Map<string, Array<() => void>> = new Map();

  constructor() {
    logger.info('[AgentSessionRuntimeService] 服务已初始化');

    // info 启动定时会话文件清扫
    this.sweepTimer = setInterval(() => {
      void this.sweepExternalSessionFiles();
      this.sweepSystemWorkspaceDirectories();
    }, SWEEP_INTERVAL_MS);

    if (this.sweepTimer && typeof this.sweepTimer.unref === 'function') {
      this.sweepTimer.unref();
    }

    // info 启动时执行一次清扫
    void this.sweepExternalSessionFiles();

    // info 启动时修复遗留消息状态
    void this.reconcileStalePendingMessages();

    // info boot reconcile：崩溃遗留的 pending assistant 行终态化（error + 清 resumeToken）
    // info AgentSessionRuntimeService 启动期恢复语义，失败不阻塞启动
    void getAgentSessionMessageService()
      .reconcileCrashOrphaned()
      .then((count) => {
        if (count > 0) {
          logger.info('[AgentSessionRuntimeService] boot reconcile 完成', {
            reconciledCount: count,
          });
        }
      })
      .catch((error) => {
        logger.warn('[AgentSessionRuntimeService] boot reconcile 失败', { error });
      });

    // info JSON→SQLite 幂等迁移（electron-store 旧存储一次性入表，失败不阻塞启动）
    void this.runLegacyStoreMigration();
  }

  // info 运行旧 JSON 存储迁移器（懒加载避免测试环境加载 electron-store）
  private async runLegacyStoreMigration(): Promise<void> {
    try {
      const { AgentSessionStoreMigrator } = await import(
        './persistence/AgentSessionStoreMigrator'
      );
      const { readLegacyAgentSessionStores } = await import(
        './persistence/legacyStoreReader'
      );
      const migrator = new AgentSessionStoreMigrator(
        readLegacyAgentSessionStores(),
      );
      await migrator.runMigration();
    } catch (error) {
      logger.warn('[AgentSessionRuntimeService] 旧存储迁移触发失败', { error });
    }
  }

  // info 创建 span
  // info 创建 OTel span 用于追踪，如果 OTel 不可用则降级为日志
  // info 提供统一的 span 创建和结束接口
  private createSpan(
    name: string,
    attributes?: Record<string, string | number | boolean>,
  ): OtelSpan {
    const span: OtelSpan = {
      setAttribute(key: string, value: string | number | boolean): void {
        logger.debug('[Span] 设置属性', {
          span: name,
          key,
          value: String(value),
        });
      },
      addEvent(
        eventName: string,
        eventAttributes?: Record<string, unknown>,
      ): void {
        logger.debug('[Span] 添加事件', {
          span: name,
          event: eventName,
          attributes: eventAttributes,
        });
      },
      end(): void {
        logger.debug('[Span] 结束', { span: name });
      },
    };

    if (attributes) {
      for (const [key, value] of Object.entries(attributes)) {
        span.setAttribute(key, value);
      }
    }

    return span;
  }

  // info 确保会话有容器级 traceId（不存在则生成）
  // info 调用方在 beginTurn 前调用，生成后通过 input.traceId 传入
  ensureTraceId(sessionId: string): string {
    const entry = this.entries.get(sessionId);
    if (entry?.sessionTraceId) return entry.sessionTraceId;

    // info 生成 32 位 hex traceId
    const traceId = generateTraceId();
    if (entry) {
      entry.sessionTraceId = traceId;
    }
    return traceId;
  }

  // info 为当前轮次创建 trace 子 span
  // info 使用 startAiChildTurnSpan 在容器级 traceId 下创建子 span
  private startRuntimeRootSpan(
    entry: AgentSessionRuntimeEntry,
  ): AiTurnTraceHandle | undefined {
    const traceId = entry.sessionTraceId;
    if (!traceId) return undefined;

    // info 创建 ai.turn span
    const turnTrace = startAiChildTurnSpan(
      'ai.turn',
      {
        attributes: {
          'session.id': entry.sessionId,
          'session.topic_id': entry.topicId,
          'session.agent_id': entry.agentId,
          'session.trigger': 'submit-message',
          'session.role': 'assistant',
        },
      },
      {
        topicId: entry.topicId,
        sessionId: entry.sessionId,
      },
      traceId,
    );

    return turnTrace;
  }

  // info 构建 driver 连接的 trace 上下文
  // info 供下游子 span 注入同一 traceId
  private sessionTraceContext(
    entry: AgentSessionRuntimeEntry,
  ): AgentRuntimeTraceContext | undefined {
    const traceId = entry.sessionTraceId;
    if (!traceId) return undefined;
    return {
      topicId: entry.topicId,
      traceId,
      // info deriveRootSpanId 从 traceId 派生稳定的 rootSpanId
      rootSpanId: deriveRootSpanId(traceId),
      sessionId: entry.sessionId,
      turnId: entry.currentTurn?.turnId ?? '',
    };
  }

  // info ============ 公共 API ============

  // info 开始一个新的轮次
  // info 返回 turnId 和 abortController
  beginTurn(input: BeginAgentSessionTurnInput): {
    turnId: string;
    abortController: AbortController;
  } {
    const turnId = generateUUID();
    const existing = this.entries.get(input.sessionId);

    // 创建 span
    const span = this.createSpan('agentSession.beginTurn', {
      'session.id': input.sessionId,
      'agent.id': input.agentId,
      'agent.type': input.agentType,
    });

    const turn: AgentSessionTurn = {
      turnId,
      userMessage: input.userMessage,
      admitted: false,
      terminalStatus: undefined,
      activeToolIds: new Set(),
      headless: input.headless === true,
    };

    if (existing && existing.status === 'idle') {
      // info 复用空闲连接
      this.clearIdleTimer(existing);
      existing.pendingTurns = [];
      existing.topicId = input.topicId;
      // info 保存容器级 traceId（调用方通过 ensureTraceId 生成）
      existing.sessionTraceId = input.traceId ?? existing.sessionTraceId;
      existing.agentId = input.agentId;
      existing.agentType = input.agentType;
      existing.status = 'active';
      existing.currentTurn = turn;
      existing.steerMessageIds = undefined;
      existing.headlessMessageIds = undefined;
      existing.rolling = false;
      existing.rollBuffer = undefined;
      existing.rollSteerInputs = undefined;
      existing.rollHeadless = undefined;
      existing.assistantMessageContent = undefined;
      existing.persistenceBackend = this.createPersistenceListener();
      existing.persistenceListener = new PersistenceListener({
        sessionId: input.sessionId,
        topicId: input.topicId,
        turnId,
        backend: new AgentSessionSqliteBackend(),
        role: 'assistant',
      });
      existing.traceFlushListener = this.createTraceFlushListener();
      existing.terminalListener = this.createTerminalListener();
      existing.firstTextAt = undefined;
      existing.reasoningStartedAt = undefined;
      existing.reasoningEndedAt = undefined;
      existing.toolCallStartedAt = undefined;
      existing.toolCallEndedAt = undefined;
      existing.streamingStartedAt = Date.now();
      existing.connectionTarget = {
        agentId: input.agentId,
        agentType: input.agentType,
        modelId: undefined,
        tags: [`agent:${input.agentId}`, `type:${input.agentType}`],
      };

      // info 创建 trace 子 span
      existing.currentTurnTrace = this.startRuntimeRootSpan(existing);

      logger.info('[AgentSessionRuntimeService] 复用空闲连接开始轮次', {
        sessionId: input.sessionId,
        turnId,
      });

      span.end();

      return { turnId, abortController: new AbortController() };
    }

    // info 关闭现有连接后创建新入口
    if (existing) {
      this.closeSession(input.sessionId);
    }

    const entry: AgentSessionRuntimeEntry = {
      sessionId: input.sessionId,
      topicId: input.topicId,
      agentId: input.agentId,
      agentType: input.agentType,
      status: 'active',
      pendingTurns: [],
      driver: null,
      connection: null,
      connectionLoop: null,
      connecting: null,
      currentTurn: turn,
      lastResumeToken: undefined,
      lastTerminalStatus: undefined,
      idleTimer: undefined,
      steerMessageIds: undefined,
      headlessMessageIds: undefined,
      rolling: undefined,
      rollBuffer: undefined,
      rollSteerInputs: undefined,
      rollHeadless: undefined,
      startingNextTurn: undefined,
      compacting: undefined,
      // info 保存容器级 traceId（调用方通过 ensureTraceId 生成）
      sessionTraceId: input.traceId,
      currentTurnTrace: undefined,
      assistantMessageId: undefined,
      assistantMessageContent: undefined,
      persistenceBackend: this.createPersistenceListener(),
      persistenceListener: new PersistenceListener({
        sessionId: input.sessionId,
        topicId: input.topicId,
        turnId,
        backend: new AgentSessionSqliteBackend(),
        role: 'assistant',
      }),
      traceFlushListener: this.createTraceFlushListener(),
      terminalListener: this.createTerminalListener(),
      firstTextAt: undefined,
      reasoningStartedAt: undefined,
      reasoningEndedAt: undefined,
      toolCallStartedAt: undefined,
      toolCallEndedAt: undefined,
      streamingStartedAt: Date.now(),
      connectionTarget: {
        agentId: input.agentId,
        agentType: input.agentType,
        modelId: undefined,
        tags: [`agent:${input.agentId}`, `type:${input.agentType}`],
      },
    };

    this.entries.set(input.sessionId, entry);

    // info 创建 trace 子 span
    entry.currentTurnTrace = this.startRuntimeRootSpan(entry);

    logger.info('[AgentSessionRuntimeService] 创建新入口开始轮次', {
      sessionId: input.sessionId,
      turnId,
    });

    span.end();

    return { turnId, abortController: new AbortController() };
  }

  // info 预连接会话（预热连接）
  // info 在第一次轮次前打开会话的运行时连接
  // info 创建驱动实例并建立连接，同时刷新上下文使用情况和支持的命令
  async primeConnection(sessionId: string): Promise<void> {
    try {
      const existing = this.entries.get(sessionId);
      if (existing) {
        // info 已有入口，确保连接已建立
        if (existing.connection) {
          logger.info('[AgentSessionRuntimeService] 重新预连接，连接已存在', {
            sessionId,
          });
          return;
        }
        // info 入口存在但无连接，尝试建立连接
        const connected = await this.ensureConnection(existing);
        if (connected) {
          logger.info('[AgentSessionRuntimeService] 预连接已建立（复用入口）', {
            sessionId,
          });
        }
        return;
      }

      // info 创建新入口（idle 状态，等待轮次开始）
      const entry: AgentSessionRuntimeEntry = {
        sessionId,
        topicId: buildAgentSessionTopicId(sessionId),
        agentId: '',
        agentType: '',
        status: 'idle',
        pendingTurns: [],
        driver: null,
        connection: null,
        connectionLoop: null,
        connecting: null,
        currentTurn: null,
        lastResumeToken: undefined,
        lastTerminalStatus: undefined,
        idleTimer: undefined,
        steerMessageIds: undefined,
        headlessMessageIds: undefined,
        rolling: undefined,
        rollBuffer: undefined,
        rollSteerInputs: undefined,
        rollHeadless: undefined,
        startingNextTurn: undefined,
        compacting: undefined,
        sessionTraceId: undefined,
        currentTurnTrace: undefined,
        assistantMessageId: undefined,
        assistantMessageContent: undefined,
        persistenceBackend: undefined,
        persistenceListener: undefined,
        traceFlushListener: undefined,
        terminalListener: undefined,
        firstTextAt: undefined,
        reasoningStartedAt: undefined,
        reasoningEndedAt: undefined,
        toolCallStartedAt: undefined,
        toolCallEndedAt: undefined,
        streamingStartedAt: undefined,
        connectionTarget: undefined,
      };

      this.entries.set(sessionId, entry);

      // info 建立实际连接
      const connected = await this.ensureConnection(entry);
      if (connected) {
        logger.info('[AgentSessionRuntimeService] 预连接成功', { sessionId });
      } else {
        logger.warn('[AgentSessionRuntimeService] 预连接失败，入口保持空闲', {
          sessionId,
        });
      }

      // info 连接建立后刷新支持的命令
      if (connected) {
        await this.refreshSupportedCommandsForSession(sessionId);
      }

      // info 空闲入口设置 TTL 自动清理
      if (entry.status === 'idle' && !entry.currentTurn) {
        this.refreshIdleTimer(entry);
      }

      logger.info('[AgentSessionRuntimeService] 预连接完成', { sessionId });
    } catch (error) {
      logger.warn('[AgentSessionRuntimeService] 预连接失败', {
        sessionId,
        error,
      });
    }
  }

  // info 释放空闲连接
  releaseIdleConnection(sessionId: string): void {
    if (this.isSessionBusy(sessionId)) {
      logger.info('[AgentSessionRuntimeService] 会话忙，跳过释放连接', {
        sessionId,
      });
      return;
    }
    this.closeSession(sessionId);
    logger.info('[AgentSessionRuntimeService] 已释放空闲连接', { sessionId });
  }

  // info 排队用户消息（用于 mid-turn steer）
  enqueueUserMessage(
    sessionId: string,
    message: string,
    skills?: string[],
    cwd?: string,
  ): void {
    const entry = this.entries.get(sessionId);
    if (!entry) {
      logger.warn('[AgentSessionRuntimeService] 会话不存在，无法排队消息', {
        sessionId,
      });
      return;
    }

    // info 更新技能白名单（供 connectDriver 注入 Claude Code SDK）
    // info skills 变化会触发 rebuild 签名差异，连接重建时生效
    if (skills && skills.length > 0) {
      entry.skills = skills;
    }

    // info 更新参考项目路径(cwd,来自 $ workspace token,限制执行范围)
    // info cwd 变化会触发 rebuild 签名差异，连接重建时生效
    if (cwd) {
      entry.cwd = cwd;
    }

    // info 检查是否在活跃轮次中
    if (entry.currentTurn && !entry.currentTurn.terminalStatus) {
      // info 正在轮次中，尝试通过 connection.redirect 注入 steer 消息
      // info redirect 会将消息暂存到 SteerHolder.pending 并 arm steer-boundary
      const input: AgentRuntimeUserInput = {
        message,
        systemReminder: true,
      };

      // info 调用 redirect 注入 steer 消息
      // info redirect 返回 true 表示消息已暂存待注入；返回 false（如带附件/无活跃连接）时回退到排队
      if (entry.connection?.redirect(input)) {
        if (!entry.steerMessageIds) {
          entry.steerMessageIds = new Set();
        }

        logger.info(
          '[AgentSessionRuntimeService] 消息已通过 redirect 注入 steer',
          {
            sessionId,
            messageLength: message.length,
          },
        );
        return;
      }

      // info redirect 不可用（带附件/无活跃连接），回退到排队等待下一轮
      entry.pendingTurns.push({ message });

      logger.info(
        '[AgentSessionRuntimeService] redirect 不可用，消息加入 pending 队列',
        {
          sessionId,
          pendingCount: entry.pendingTurns.length,
        },
      );
    } else {
      // info 无活跃轮次，加入 pendingTurns 队列
      entry.pendingTurns.push({ message });

      logger.info('[AgentSessionRuntimeService] 消息已加入 pending 队列', {
        sessionId,
        pendingCount: entry.pendingTurns.length,
      });
    }
  }

  // info 标记轮次为终端状态
  // info 当 rolling === true 时，表示 A1a 关闭但 A2 延续轮次即将开始
  markTurnTerminal(
    sessionId: string,
    status: AgentSessionRuntimeTerminalStatus,
  ): void {
    const span = this.createSpan('agentSession.markTurnTerminal', {
      'session.id': sessionId,
      status: status,
    });

    const entry = this.entries.get(sessionId);
    if (!entry) {
      span.end();
      return;
    }

    // info 滚动状态：A1a 在 steer 注入边界关闭，保持活跃状态并调度延续轮次 A2
    if (entry.rolling) {
      if (entry.currentTurn) {
        entry.currentTurn.terminalStatus = status;
      }
      if (status === 'success') {
        // info 结束 A1a 的 trace span（A2 将创建自己的 span）
        if (entry.currentTurnTrace) {
          entry.currentTurnTrace.end('ok');
          entry.currentTurnTrace = undefined;
        }
        entry.status = 'active';
        entry.lastTerminalStatus = status;
        this.scheduleContinuationTurn(entry);
        span.end();
        return;
      }
      // info 非成功状态放弃滚动
      entry.rolling = false;
      entry.rollBuffer = undefined;
      entry.rollSteerInputs = undefined;
      entry.rollHeadless = undefined;
    }

    // info 清理 steer 相关状态
    if (entry.steerMessageIds) {
      entry.steerMessageIds = undefined;
    }
    if (entry.headlessMessageIds) {
      entry.headlessMessageIds = undefined;
    }

    // info 重置滚动状态
    entry.rolling = false;
    entry.rollBuffer = undefined;
    entry.rollSteerInputs = undefined;
    entry.rollHeadless = undefined;

    if (entry.currentTurn) {
      entry.currentTurn.terminalStatus = status;
      entry.lastTerminalStatus = status;
      entry.currentTurn = null;
    }

    // info 结束 trace span（根据终端状态设置 span 状态）
    if (entry.currentTurnTrace) {
      const traceStatus =
        status === 'success' ? 'ok' : status === 'error' ? 'error' : 'aborted';
      entry.currentTurnTrace.end(traceStatus);
      entry.currentTurnTrace = undefined;
    }

    // info 清理 PersistenceListener
    entry.persistenceListener = undefined;

    // info 检查是否有待处理的轮次
    if (entry.pendingTurns.length > 0) {
      entry.status = 'active';
      logger.info('[AgentSessionRuntimeService] 轮次结束，有待处理消息', {
        sessionId,
        pendingCount: entry.pendingTurns.length,
      });
      // info 调度下一个轮次
      this.scheduleNextTurn(entry);
    } else {
      entry.status = 'idle';
      this.refreshIdleTimer(entry);
      logger.info('[AgentSessionRuntimeService] 轮次结束，进入空闲', {
        sessionId,
        status,
      });
    }

    span.end();
  }

  // info 关闭会话
  closeSession(sessionId: string): void {
    const entry = this.entries.get(sessionId);
    if (!entry) return;

    this.clearIdleTimer(entry);

    // info 结束未关闭的 trace span
    if (entry.currentTurnTrace) {
      entry.currentTurnTrace.end('aborted');
      entry.currentTurnTrace = undefined;
    }

    // info 清理 SteerHolder
    removeSteerHolder(sessionId);

    // info 清理工具审批
    toolApprovalRegistry.abort(sessionId, 'session-closed');

    // info 清理终端监听器
    entry.terminalListener = undefined;

    // info 清理会话
    cleanupSession(sessionId);

    // info 销毁连接（新 connection 字段）
    if (entry.connection) {
      try {
        entry.connection.disconnect();
      } catch (error) {
        logger.warn('[AgentSessionRuntimeService] 连接断开失败', {
          sessionId,
          error,
        });
      }
      entry.connection = null;
    }

    // info 销毁旧驱动（兼容旧字段）
    if (entry.driver && entry.driver !== entry.connection) {
      try {
        entry.driver.disconnect();
      } catch (error) {
        logger.warn('[AgentSessionRuntimeService] 驱动断开失败', {
          sessionId,
          error,
        });
      }
    }

    this.entries.delete(sessionId);

    // info 中止 StreamManager 中的流（清理监听器和执行单元）
    getStreamManager().abort(
      buildAgentSessionTopicId(sessionId),
      'session-closed',
    );

    // 清理 agent 更新监听
    this.onAgentUpdateCallbacks.delete(sessionId);

    // 清理 connectionTarget
    entry.connectionTarget = undefined;

    logger.info('[AgentSessionRuntimeService] 会话已关闭', { sessionId });
  }

  // info 检查会话是否忙
  isSessionBusy(sessionId: string): boolean {
    const entry = this.entries.get(sessionId);
    if (!entry) return false;
    return (
      entry.startingNextTurn === true ||
      entry.rolling === true ||
      entry.compacting === true ||
      entry.pendingTurns.length > 0 ||
      (entry.currentTurn !== null && !entry.currentTurn.terminalStatus)
    );
  }

  // info P0-B: 中止会话的 pendingTurns 队列
  // info 由 StreamManager.abort 在 Agent Session topic 无活跃流时委托调用
  // info 清空 pendingTurns，保留当前轮次（由调用方另行中止）
  // info 被丢弃的用户消息行保留在历史中供用户重发
  abortPendingTurn(sessionId: string, reason: string): void {
    const entry = this.entries.get(sessionId);
    if (!entry) {
      logger.info('[AgentSessionRuntimeService] abortPendingTurn: 会话不存在', {
        sessionId,
        reason,
      });
      return;
    }

    const dropped = entry.pendingTurns.length;
    if (dropped > 0) {
      entry.pendingTurns = [];
      logger.info('[AgentSessionRuntimeService] 已中止 pendingTurns', {
        sessionId,
        reason,
        droppedCount: dropped,
      });
    }
  }

  // info 检查当前轮次是否为 headless 模式
  isCurrentTurnHeadless(sessionId: string): boolean {
    return this.entries.get(sessionId)?.currentTurn?.headless === true;
  }

  // info 获取运行时快照
  getSnapshot(sessionId: string): AgentSessionRuntimeSnapshot | null {
    const entry = this.entries.get(sessionId);
    if (!entry) return null;

    return {
      sessionId: entry.sessionId,
      topicId: entry.topicId,
      status: entry.status,
      pendingMessageCount: entry.pendingTurns.length,
      lastTerminalStatus: entry.lastTerminalStatus,
      resumeToken: entry.lastResumeToken,
      activeToolCount: entry.currentTurn?.activeToolIds.size ?? 0,
      assistantMessageId: entry.assistantMessageId,
      compacting: entry.compacting,
    };
  }

  // info 获取所有活跃会话的快照列表
  getAllSnapshots(): AgentSessionRuntimeSnapshot[] {
    const snapshots: AgentSessionRuntimeSnapshot[] = [];
    for (const entry of this.entries.values()) {
      snapshots.push({
        sessionId: entry.sessionId,
        topicId: entry.topicId,
        status: entry.status,
        pendingMessageCount: entry.pendingTurns.length,
        lastTerminalStatus: entry.lastTerminalStatus,
        resumeToken: entry.lastResumeToken,
        activeToolCount: entry.currentTurn?.activeToolIds.size ?? 0,
        assistantMessageId: entry.assistantMessageId,
        compacting: entry.compacting,
      });
    }
    return snapshots;
  }

  // info 获取所有会话 ID 列表
  getAllSessionIds(): string[] {
    return Array.from(this.entries.keys());
  }

  // 注册 agent 更新监听
  // 当 agent 配置更新时，外部可以调用此回调来更新会话配置
  registerAgentUpdateListener(sessionId: string, callback: () => void): void {
    const listeners = this.onAgentUpdateCallbacks.get(sessionId) || [];
    listeners.push(callback);
    this.onAgentUpdateCallbacks.set(sessionId, listeners);
    logger.info('[AgentSessionRuntimeService] 已注册 agent 更新监听', {
      sessionId,
    });
  }

  // 通知 agent 更新
  // 外部在 agent 配置变更时调用
  notifyAgentUpdated(sessionId: string): void {
    const listeners = this.onAgentUpdateCallbacks.get(sessionId);
    if (listeners) {
      for (const callback of listeners) {
        try {
          callback();
        } catch (error) {
          logger.warn('[AgentSessionRuntimeService] agent 更新回调异常', {
            sessionId,
            error,
          });
        }
      }
    }
  }

  // info 处理 agent 更新
  // info 当代理配置更新时，先尝试通过 driver.reconcile 热更新；
  // info 根据协调结果决定是保持连接、热补丁、重建连接还是关闭会话
  // info 返回协调结果，便于测试与上层决策
  async handleAgentUpdated(
    sessionId: string,
    newAgentId: string,
    newAgentType: string,
    updates?: {
      // info 新的权限模式（来自 agent 配置）
      permissionMode?: string;
      // info 禁用工具列表
      disabledTools?: string[];
      // info SDK 配置选项（用于 rebuild 签名比较与工具策略热更新）
      sdkOptions?: ClaudeCodeReconcileOptions;
    },
  ): Promise<void> {
    const entry = this.entries.get(sessionId);
    if (!entry) {
      logger.warn(
        '[AgentSessionRuntimeService] handleAgentUpdated: 会话不存在',
        { sessionId },
      );
      return;
    }

    // 构建新的连接目标
    const newTarget: ConnectionTarget = {
      agentId: newAgentId,
      agentType: newAgentType,
      modelId: updates?.sdkOptions?.model as string | undefined,
      tags: [`agent:${newAgentId}`, `type:${newAgentType}`],
    };

    // info 第一阶段：尝试通过 driver.reconcile 热更新（不重建连接）
    // info 仅当 agentId/agentType 一致时才尝试热更新，避免跨 agent 误用
    const canHotPatch =
      entry.connectionTarget?.agentId === newAgentId &&
      entry.connectionTarget?.agentType === newAgentType &&
      !!entry.connection;

    if (canHotPatch && updates?.permissionMode) {
      const result = await this.applyReconcileResult(sessionId, entry, {
        permissionMode: updates.permissionMode,
        disabledTools: updates.disabledTools,
        sdkOptions: updates.sdkOptions,
      });
      // info reconcile 成功热更新（current/patched），同步连接目标后返回
      if (result === 'current' || result === 'patched') {
        entry.connectionTarget = newTarget;
        this.notifyAgentUpdated(sessionId);
        return;
      }
      // info 'rebuild' / 'invalid' / 'failed' 进入第二阶段关闭逻辑
    }

    // info 第二阶段：检查连接目标是否变化，决定是否关闭重建
    if (!connectionTargetEquals(entry.connectionTarget, newTarget)) {
      logger.info(
        '[AgentSessionRuntimeService] agent 配置已更新，开始重建连接',
        {
          sessionId,
          oldTarget: entry.connectionTarget,
          newTarget,
        },
      );

      // 更新连接目标
      entry.connectionTarget = newTarget;

      // 如果存在活跃连接，需要重建
      if (entry.connection) {
        await this.closeFailedPolicyUpdateConnection(sessionId);
      }

      // 通知 agent 更新监听器
      this.notifyAgentUpdated(sessionId);
    } else if (canHotPatch && updates?.permissionMode) {
      // info agentId/agentType 未变但 reconcile 失败：记录后通知监听器
      logger.info(
        '[AgentSessionRuntimeService] reconcile 未热应用，已按目标一致性处理',
        { sessionId },
      );
      this.notifyAgentUpdated(sessionId);
    }
  }

  // info 按 agentId 通知所有相关会话
  // info 外部 agent 配置更新时只需知道 agentId，本方法遍历所有活跃会话
  // info 对每个匹配的会话调用 handleAgentUpdated，传入可选的更新信息
  async notifyAgentUpdatedByAgentId(
    agentId: string,
    updates?: {
      permissionMode?: string;
      disabledTools?: string[];
      sdkOptions?: ClaudeCodeReconcileOptions;
    },
  ): Promise<void> {
    // info 收集所有匹配 agentId 的会话 ID（避免在迭代中修改 entries）
    const matchedSessionIds: string[] = [];
    let matchedAgentType = '';
    for (const entry of this.entries.values()) {
      if (entry.agentId === agentId) {
        matchedSessionIds.push(entry.sessionId);
        if (!matchedAgentType) {
          matchedAgentType = entry.agentType;
        }
      }
    }

    if (matchedSessionIds.length === 0) {
      logger.info(
        '[AgentSessionRuntimeService] notifyAgentUpdatedByAgentId: 无匹配会话',
        { agentId },
      );
      return;
    }

    logger.info(
      '[AgentSessionRuntimeService] notifyAgentUpdatedByAgentId: 派发到匹配会话',
      { agentId, sessionCount: matchedSessionIds.length },
    );

    // info 逐个处理匹配会话
    for (const sessionId of matchedSessionIds) {
      await this.handleAgentUpdated(
        sessionId,
        agentId,
        matchedAgentType,
        updates,
      );
    }
  }

  // info 执行 reconcile 并解释返回值
  // info 返回值含义：'current' / 'patched' / 'rebuild' / 'invalid' / 'failed'
  // info 'rebuild' 时关闭会话（外部下次 beginTurn 会重建连接）
  // info 'invalid' / 'failed' 时关闭会话并标记 error
  private async applyReconcileResult(
    sessionId: string,
    entry: AgentSessionRuntimeEntry,
    params: {
      permissionMode: string;
      disabledTools?: string[];
      sdkOptions?: ClaudeCodeReconcileOptions;
    },
  ): Promise<ReconcileResult> {
    const connection = entry.connection;
    if (!connection) {
      return 'rebuild';
    }

    let result: ReconcileResult;
    try {
      result = await connection.reconcile(params.permissionMode, {
        disabledTools: params.disabledTools,
        sdkOptions: params.sdkOptions as Record<string, unknown> | undefined,
      });
    } catch (error) {
      logger.warn(
        '[AgentSessionRuntimeService] driver.reconcile 抛出异常，关闭会话',
        { sessionId, error },
      );
      await this.closeFailedPolicyUpdateConnection(sessionId);
      return 'failed';
    }

    switch (result) {
      case 'current':
      case 'patched':
        logger.info(
          '[AgentSessionRuntimeService] reconcile 已热应用，保持连接',
          { sessionId, result },
        );
        break;
      case 'rebuild':
        logger.info(
          '[AgentSessionRuntimeService] reconcile 返回 rebuild，关闭会话以重建',
          { sessionId },
        );
        await this.closeFailedPolicyUpdateConnection(sessionId);
        break;
      case 'invalid':
        logger.warn(
          '[AgentSessionRuntimeService] reconcile 返回 invalid，关闭会话',
          { sessionId },
        );
        await this.closeFailedPolicyUpdateConnection(sessionId);
        break;
      case 'failed':
        logger.warn(
          '[AgentSessionRuntimeService] reconcile 返回 failed，关闭会话',
          { sessionId },
        );
        await this.closeFailedPolicyUpdateConnection(sessionId);
        break;
    }

    return result;
  }

  // info 关闭连接并清理（策略更新失败时）
  // info 关闭旧连接，释放资源，但保留会话入口
  // info 断裂点 7.NEW.4 修复：若会话仍活跃（有 pending turns 或 currentTurn），自动重连
  // info 避免在 reconcile 过程中造成无限重连循环（ensureConnection 内部已有连接互斥）
  async closeFailedPolicyUpdateConnection(sessionId: string): Promise<void> {
    const entry = this.entries.get(sessionId);
    if (!entry) return;

    // 关闭当前连接
    if (entry.connection) {
      try {
        await entry.connection.disconnect();
      } catch (error) {
        logger.warn('[AgentSessionRuntimeService] 关闭连接失败', {
          sessionId,
          error,
        });
      }
      entry.connection = null;
      entry.connectionLoop = null;
      entry.connecting = null;
    }

    // 清理驱动
    if (entry.driver) {
      try {
        await entry.driver.disconnect();
      } catch (error) {
        logger.warn('[AgentSessionRuntimeService] 关闭驱动失败', {
          sessionId,
          error,
        });
      }
      entry.driver = null;
    }

    entry.status = 'idle';
    entry.lastTerminalStatus = 'error';

    logger.info('[AgentSessionRuntimeService] 已关闭因策略更新失败的连接', {
      sessionId,
    });

    // info 断裂点 7.NEW.4: rebuild 后自动重连
    // info 会话仍活跃（有 pending turns 或未终止的 currentTurn）时尝试重建连接
    // info 重连失败仅记录错误，不崩溃；ensureConnection 内部不会抛出异常
    const hasActiveTurn =
      entry.pendingTurns.length > 0 ||
      (entry.currentTurn !== null && !entry.currentTurn.terminalStatus);

    if (hasActiveTurn) {
      logger.info('[AgentSessionRuntimeService] 检测到活跃轮次，尝试重建连接', {
        sessionId,
        hasCurrentTurn: entry.currentTurn !== null,
        pendingCount: entry.pendingTurns.length,
      });

      try {
        const reconnected = await this.ensureConnection(entry);
        if (reconnected) {
          logger.info('[AgentSessionRuntimeService] rebuild 后自动重连成功', {
            sessionId,
          });
        } else {
          logger.warn('[AgentSessionRuntimeService] rebuild 后自动重连失败', {
            sessionId,
          });
        }
      } catch (error) {
        // info 重连异常不崩溃，仅记录错误
        logger.warn('[AgentSessionRuntimeService] rebuild 后自动重连异常', {
          sessionId,
          error,
        });
      }
    }
  }

  // info 修复遗留的消息状态（启动时调用）
  // info 查找崩溃后遗留的 pending 消息，将其标记为 error
  // info 防止消息永远显示为"加载中"状态
  // info 返回已修复的条目数量
  async reconcileStalePendingMessages(): Promise<number> {
    let reconciledCount = 0;
    for (const entry of this.entries.values()) {
      // info 检查是否有卡在 active 状态但无实际连接的入口
      if (entry.status === 'active' && !entry.connection) {
        // info 标记为 error
        entry.status = 'idle';
        entry.lastTerminalStatus = 'error';
        if (entry.currentTurn) {
          entry.currentTurn.terminalStatus = 'error';
          entry.currentTurn = null;
        }
        reconciledCount++;
        logger.info('[AgentSessionRuntimeService] 已修复遗留消息状态', {
          sessionId: entry.sessionId,
        });
      }

      // info 清理 dangling 的 pending 消息
      if (entry.pendingTurns.length > 0 && !entry.connection) {
        entry.pendingTurns = [];
        reconciledCount++;
        logger.info(
          '[AgentSessionRuntimeService] 已清理 dangling pending 消息',
          {
            sessionId: entry.sessionId,
          },
        );
      }
    }
    if (reconciledCount > 0) {
      logger.info('[AgentSessionRuntimeService] 消息状态修复完成', {
        reconciledCount,
      });
    }
    return reconciledCount;
  }

  // info P2-E: 对账 entry 的快照模型
  // info 启动时或恢复会话时调用，确保使用正确的模型
  // info 检查 entry.connectionTarget.modelId 与当前模型是否一致
  // info 如果模型变更，更新 connectionTarget.modelId 并返回 true
  // info 返回 false 表示模型未变更或 entry 不存在
  reconcileEntrySnapshotModel(
    sessionId: string,
    currentModelId: string | undefined,
    currentModelName?: string,
  ): boolean {
    const entry = this.entries.get(sessionId);
    if (!entry || !entry.connectionTarget) return false;

    // info 构造当前快照
    const snapshot: SnapshotModel = {
      modelId: entry.connectionTarget.modelId,
      modelName: entry.connectionTarget.modelId,
    };

    // info 对账快照模型
    const reconciled = reconcileSnapshotModel(
      snapshot,
      currentModelId,
      currentModelName,
    );

    // info 模型变更，更新 connectionTarget
    if (reconciled && reconciled.modelId !== entry.connectionTarget.modelId) {
      const oldModelId = entry.connectionTarget.modelId;
      entry.connectionTarget.modelId = reconciled.modelId;
      logger.info('[AgentSessionRuntimeService] 快照模型已对账更新', {
        sessionId,
        oldModelId,
        newModelId: reconciled.modelId,
      });
      return true;
    }

    return false;
  }

  // info 打开轮次流：返回一个 ReadableStream，用于接收该轮次的 UIMessageChunk
  // info 调用 ensureConnection 确保连接已建立，然后 admitTurn 将用户消息发送到驱动
  openTurnStream(sessionId: string): ReadableStream<UIMessageChunk> {
    const entry = this.entries.get(sessionId);
    if (!entry) {
      throw new Error(`会话不存在: ${sessionId}`);
    }

    const span = this.createSpan('agentSession.openTurnStream', {
      'session.id': sessionId,
    });

    return new ReadableStream<UIMessageChunk>({
      start: async (controller) => {
        try {
          // info 确保连接已建立
          const connected = await this.ensureConnection(entry);
          if (!connected) {
            controller.error(new Error('无法建立运行时连接'));
            span.end();
            return;
          }

          // info 设置当前轮次的 controller
          if (entry.currentTurn) {
            (
              entry.currentTurn as unknown as {
                controller: ReadableStreamDefaultController<UIMessageChunk>;
              }
            ).controller = controller;
          }

          // info 标记轮次为已接收（admitTurn）
          this.admitTurn(entry);
          span.end();
        } catch (error) {
          controller.error(error);
          span.end();
        }
      },
      cancel: () => {
        // info 流被取消时关闭当前轮次
        // info M8: 调用 markTurnTerminal 收口会话状态，避免会话永久卡 active
        if (entry.currentTurn) {
          entry.currentTurn.terminalStatus = 'paused';
        }
        this.markTurnTerminal(sessionId, 'paused');
      },
    });
  }

  // info 检查会话是否会继续当前主题
  // info 用于判断当前轮次结束后是否需要保持流活跃
  willContinueTopic(topicId: string): boolean {
    if (!isAgentSessionTopic(topicId)) return false;
    const sessionId = extractAgentSessionId(topicId);
    const entry = this.entries.get(sessionId);
    if (!entry) return false;

    return (
      entry.pendingTurns.length > 0 ||
      entry.startingNextTurn === true ||
      entry.rolling === true ||
      entry.compacting === true
    );
  }

  // info 确保连接已建立
  // info 如果已有连接则返回 true；如果正在连接中则等待；否则创建新连接
  private async ensureConnection(
    entry: AgentSessionRuntimeEntry,
  ): Promise<boolean> {
    // info 已有驱动且已连接，直接返回 true
    if (entry.connection) {
      return true;
    }

    // info 正在连接中，等待共享 promise
    if (entry.connecting) {
      return entry.connecting;
    }

    // info 创建连接 promise
    const connectPromise = this.connectDriver(entry);
    entry.connecting = connectPromise;

    try {
      const connected = await connectPromise;
      return connected;
    } finally {
      if (entry.connecting === connectPromise) {
        entry.connecting = null;
      }
    }
  }

  // info 实际连接驱动
  private async connectDriver(
    entry: AgentSessionRuntimeEntry,
  ): Promise<boolean> {
    try {
      // info 创建事件队列，用于桥接驱动回调
      const eventQueue = new AsyncEventQueue<ServiceRuntimeEvent>();

      // info 按运行时类型获取驱动描述符（未注册时回退 claude-code）
      registerRuntimeDrivers();
      const runtimeDriver =
        runtimeDriverRegistry.get(entry.agentType) ??
        runtimeDriverRegistry.get('claude-code');
      if (!runtimeDriver) {
        throw new Error(
          `[AgentSessionRuntimeService] 未找到可用的运行时驱动: ${entry.agentType}`,
        );
      }

      // info 创建驱动实例
      const driver = runtimeDriver.createInstance({
        sessionId: entry.sessionId,
        onChunk: (chunk: UIMessageChunk) => {
          eventQueue.push({ type: 'chunk', chunk });
        },
        onDone: () => {
          eventQueue.push({ type: 'turn-complete' });
        },
        onError: (error: Error) => {
          eventQueue.push({ type: 'error', error });
        },
        onEvent: (runtimeEvent: RuntimeEventExt) => {
          // info 将驱动层事件转换为服务层事件
          switch (runtimeEvent.type) {
            case 'steer-boundary':
              eventQueue.push({
                type: 'steer-boundary',
                inputs: (
                  runtimeEvent as unknown as {
                    data?: { inputs?: AgentRuntimeUserInput[] };
                  }
                ).data?.inputs,
              });
              break;
            case 'steer-undelivered':
              eventQueue.push({ type: 'steer-undelivered' });
              break;
            case 'compaction-start':
              eventQueue.push({
                type: 'compaction-start',
                trigger: (
                  runtimeEvent as unknown as { data?: { trigger?: string } }
                ).data?.trigger,
              });
              break;
            case 'compaction-complete':
              eventQueue.push({ type: 'compaction-complete' });
              break;
            case 'compaction-error':
              eventQueue.push({
                type: 'compaction-error',
                error: (
                  runtimeEvent as unknown as { data?: { error?: string } }
                ).data?.error,
              });
              break;
            default:
              break;
          }
        },
      });

      // info 从持久化存储恢复 resumeToken（冷启动恢复）
      // info 仅在 entry 内存中无 token 时从存储读取
      await this.hydrateResumeToken(entry);

      // info 加载 MCP 服务器配置（内置 + 用户自定义）
      // info 确保 sdkOptions.mcpServers 包含完整 MCP 配置
      // info McpServerStore.getAll 已内置插件贡献 server 追加（pluginManaged），两条 runtime 共享
      const mcpConfigs = await this.loadMcpServerConfigs();

      // info 加载插件贡献技能目录（dsh 专用投影；claude-code 忽略此字段）
      // info 失败降级为空列表，不阻塞连接建立
      const pluginSkillDirs = await this.loadPluginSkillDirs(entry.cwd ?? null);

      // info 通过 runtime 中立的 buildConnectOptions 构建完整连接选项
      // info 包含 canUseTool/hooks/mcpServers/systemPrompt/env/resume 等完整字段
      // info skills: 注入技能白名单（由 enqueueUserMessage 携带，供运行时加载）
      // info pluginSkillDirs: 插件市场技能目录（dsh 挂载 customSkillDirs）
      // info permissionMode: 冷启动时从 subagent 配置读取（featureType 内置 Agent 走独立链路由调用方传入）
      const connectContext: AgentRuntimeConnectContext = {
        sessionId: entry.sessionId,
        agentId: entry.agentId,
        cwd: entry.cwd ?? process.cwd(),
        permissionMode: resolveSubagentPermissionMode(entry.agentId),
        modelId: entry.connectionTarget?.modelId,
        mcpConfigs,
        resumeToken: entry.lastResumeToken,
        skills: entry.skills,
        pluginSkillDirs,
      };
      const { options: connectOptions } =
        await runtimeDriver.buildConnectOptions(connectContext);

      // info 连接驱动
      await driver.connect?.(connectOptions);

      // info 存储连接引用
      entry.connection = driver;
      entry.driver = driver;

      // info 启动连接事件循环（消费事件队列）
      entry.connectionLoop = this.runConnectionLoop(entry, eventQueue).finally(
        () => {
          if (entry.connectionLoop === undefined) {
            entry.connection = null;
          }
        },
      );

      // info 连接后刷新上下文使用情况和支持的命令
      this.refreshContextUsage(entry, driver);
      this.refreshSupportedCommands(entry, driver);

      logger.info('[AgentSessionRuntimeService] 驱动连接已建立', {
        sessionId: entry.sessionId,
        hasResume: !!entry.lastResumeToken,
        mcpCount: mcpConfigs.length,
      });

      return true;
    } catch (error) {
      logger.warn('[AgentSessionRuntimeService] 驱动连接失败', {
        sessionId: entry.sessionId,
        error,
      });
      entry.connection = null;
      entry.driver = null;
      return false;
    }
  }

  // info 从持久化存储恢复 resumeToken
  // info 仅在 entry 内存中无 token 时从存储读取
  // info 用于冷启动恢复：entry 关闭后重建时，从存储中恢复上一次的 SDK session_id
  // info 存储源已切换为 agent_session_message 表列（ 同款），失败静默返回
  private async hydrateResumeToken(
    entry: AgentSessionRuntimeEntry,
  ): Promise<void> {
    if (entry.lastResumeToken) {
      return;
    }

    try {
      const runtimeResumeToken = await getAgentSessionMessageService().getLastRuntimeResumeToken(
        entry.sessionId,
      );
      if (runtimeResumeToken) {
        entry.lastResumeToken = runtimeResumeToken;
        logger.info('[AgentSessionRuntimeService] 从存储恢复 resumeToken', {
          sessionId: entry.sessionId,
          tokenLength: runtimeResumeToken.length,
        });
      }
    } catch (error) {
      // info 读取失败不阻塞连接流程（视为无历史 token）
      logger.warn('[AgentSessionRuntimeService] 读取 resumeToken 失败', {
        sessionId: entry.sessionId,
        error,
      });
    }
  }

  // info 加载 MCP 服务器配置（内置 + 用户自定义）
  // info 从 McpServerStore 读取所有活跃的 MCP 配置
  // info 确保 sdkOptions.mcpServers 包含完整 MCP 配置
  private async loadMcpServerConfigs(): Promise<McpServerConfig[]> {
    try {
      const { McpServerStore } = await import('../../nodeServer/store/ai/mcp');
      const allServers = await McpServerStore.getAll();
      // info 仅返回活跃的 MCP 服务器配置
      const activeServers = allServers.filter(
        (server: McpServerConfig) => server.isActive,
      );
      logger.info('[AgentSessionRuntimeService] 已加载 MCP 配置', {
        totalCount: allServers.length,
        activeCount: activeServers.length,
      });
      return activeServers;
    } catch (error) {
      logger.warn('[AgentSessionRuntimeService] 加载 MCP 配置失败', {
        error,
      });
      return [];
    }
  }

  // info 加载插件贡献技能目录（dsh skill-filesystem customSkillDirs 投影）
  // info 动态 import 避免与插件模块的加载时序耦合；失败降级空列表不阻塞连接
  private async loadPluginSkillDirs(workspaceRoot: string | null): Promise<string[]> {
    try {
      const { collectDshSkillDirsForWorkspace } = await import('../ide/plugins/pluginDshProjection');
      const dirs = await collectDshSkillDirsForWorkspace(workspaceRoot);
      if (dirs.length > 0) {
        logger.info('[AgentSessionRuntimeService] 已加载插件技能目录', {
          count: dirs.length,
        });
      }
      return dirs;
    } catch (error) {
      logger.warn('[AgentSessionRuntimeService] 加载插件技能目录失败', {
        error,
      });
      return [];
    }
  }

  // info 运行连接事件循环
  // info 消费事件队列中的事件，并调用 handleRuntimeEvent 处理
  private async runConnectionLoop(
    entry: AgentSessionRuntimeEntry,
    eventQueue: AsyncEventQueue<ServiceRuntimeEvent>,
  ): Promise<void> {
    try {
      for await (const event of eventQueue) {
        this.handleRuntimeEvent(entry, event);
      }
    } catch (error) {
      logger.warn('[AgentSessionRuntimeService] 连接事件循环异常', {
        sessionId: entry.sessionId,
        error,
      });
    }
  }

  // info 处理运行时事件
  // info 根据事件类型分发到不同的处理逻辑
  private handleRuntimeEvent(
    entry: AgentSessionRuntimeEntry,
    event: ServiceRuntimeEvent,
  ): void {
    switch (event.type) {
      case 'chunk': {
        // info 滚动中：A1a 已关闭，A2 流尚未打开，将 post-steer 块缓冲到 rollBuffer 中
        if (entry.rolling) {
          (entry.rollBuffer ??= []).push(event.chunk!);
          break;
        }
        // info 更新语义时间追踪
        const chunk = event.chunk!;
        // info 委派给 PersistenceListener 处理
        entry.persistenceListener?.onChunk(chunk);
        // info 通过 StreamManager 广播 chunk 到所有监听器
        this.broadcastChunkViaStreamManager(entry, chunk);
        // 首次文本输出时记录时间戳
        if (chunk.type === 'text-delta' && entry.firstTextAt === undefined) {
          entry.firstTextAt = Date.now();
        }
        // 推理开始时记录时间戳
        if (
          chunk.type === 'reasoning-start' &&
          entry.reasoningStartedAt === undefined
        ) {
          entry.reasoningStartedAt = Date.now();
        }
        // 推理结束时记录时间戳
        if (chunk.type === 'reasoning-end') {
          entry.reasoningEndedAt = Date.now();
        }
        // 工具调用开始时记录时间戳
        if (
          chunk.type === 'tool-input-start' &&
          entry.toolCallStartedAt === undefined
        ) {
          entry.toolCallStartedAt = Date.now();
        }
        // 工具调用完成时记录时间戳
        if (
          chunk.type === 'tool-output-available' ||
          chunk.type === 'tool-output-error' ||
          chunk.type === 'tool-output-denied'
        ) {
          entry.toolCallEndedAt = Date.now();
        }
        // info 累积 text-delta 内容到 assistantMessageContent
        if (chunk.type === 'text-delta') {
          entry.assistantMessageContent =
            (entry.assistantMessageContent ?? '') + chunk.delta;
        }
        // info 将 chunk 入队到当前轮次的 controller
        const turn = entry.currentTurn;
        if (turn && chunk && !turn.terminalStatus) {
          try {
            (
              turn as unknown as {
                controller?: ReadableStreamDefaultController<UIMessageChunk>;
              }
            ).controller?.enqueue(chunk);
          } catch {
            // info 忽略已关闭的 controller 错误
          }
        }
        break;
      }
      case 'resume-token':
        // info 更新最后恢复 token
        if (event.token) {
          entry.lastResumeToken = event.token;
          // info 持久化到 agent_session_message 表列（ 同款：token 存于最新消息行）
          getAgentSessionMessageService()
            .updateLatestMessageToken(entry.sessionId, event.token)
            .catch((error) => {
              logger.warn('[AgentSessionRuntimeService] 持久化 resumeToken 失败', {
                sessionId: entry.sessionId,
                error,
              });
            });
        }
        break;
      case 'turn-complete': {
        // info 捕获轮次 ID（terminalListener 触发 markTurnTerminal 清理前）
        const turnId = entry.currentTurn?.turnId;
        // info 标记推理结束
        entry.persistenceListener?.onReasoningEnd();
        // info 持久化消息
        entry.persistenceListener?.flush().catch((error) => {
          logger.warn('[AgentSessionRuntimeService] 持久化消息失败', {
            sessionId: entry.sessionId,
            turnId: entry.currentTurn?.turnId,
            error,
          });
        });
        // info 刷新 trace 数据
        if (entry.currentTurn) {
          entry.traceFlushListener?.onTurnComplete?.(
            entry.sessionId,
            entry.currentTurn.turnId,
          );
        }
        // info 关闭当前轮次 controller，标记轮次为终端
        if (entry.currentTurn) {
          entry.currentTurn.terminalStatus = 'success';
          try {
            (
              entry.currentTurn as unknown as {
                controller?: ReadableStreamDefaultController<UIMessageChunk>;
              }
            ).controller?.close();
          } catch {
            // info 忽略已关闭的 controller 错误
          }
          // info 持久化 assistant 消息
          this.saveAssistantMessage(entry);
        }
        // info 通过 StreamManager 广播轮次完成事件（currentTurn 仍有效，executionId 正确）
        this.broadcastDoneViaStreamManager(entry);
        // info 最后通知 terminal listener 触发 markTurnTerminal 收口并调度下一轮
        if (turnId) {
          entry.terminalListener?.onTurnComplete(entry.sessionId, turnId);
        }
        break;
      }
      case 'steer-boundary': {
        // info 捕获当前轮次 A1a 的引用与 turnId（terminalListener 清理前）
        const steerTurn = entry.currentTurn;
        const steerTurnId = steerTurn?.turnId;
        // info 关闭当前轮次 A1a 的 controller，使流消费者收到 done 并正确广播
        if (steerTurn) {
          steerTurn.terminalStatus = 'paused';
          try {
            (
              steerTurn as unknown as {
                controller?: ReadableStreamDefaultController<UIMessageChunk>;
              }
            ).controller?.close();
          } catch {
            // info 忽略已关闭的 controller 错误
          }
        }
        // info 通过 StreamManager 广播 steer 边界（暂停事件），currentTurn 仍指向 A1a，executionId 正确
        this.broadcastPausedViaStreamManager(entry);
        // info 通知 terminal listener 触发 markTurnTerminal('paused') 收口轮次状态
        if (steerTurnId) {
          entry.terminalListener?.onTurnPaused(entry.sessionId, steerTurnId);
        }
        // info 进入滚动状态，缓冲 post-steer 块
        entry.rolling = true;
        entry.rollBuffer = [];
        entry.rollSteerInputs = event.inputs;
        // info 判断是否保持 headless 模式（使用已捕获的 A1a 引用，避免 terminalListener 清理后丢失）
        entry.rollHeadless =
          steerTurn?.headless === true &&
          event.inputs?.every(
            (input) => entry.headlessMessageIds?.has(input.message) === true,
          ) === true;
        // info 清理已回放的 headless 消息 ID
        if (event.inputs && entry.headlessMessageIds) {
          for (const input of event.inputs) {
            entry.headlessMessageIds.delete(input.message);
          }
        }
        break;
      }
      case 'steer-undelivered':
        // info 未送达的 steer 消息重新入队到 pendingTurns
        if (event.inputs) {
          for (const input of event.inputs) {
            entry.pendingTurns.push({ message: input.message });
          }
        }
        break;
      case 'compaction-start':
        // info 上下文压缩开始
        entry.compacting = true;
        break;
      case 'compaction-complete':
        // info 上下文压缩完成
        entry.compacting = false;
        // info 压缩完成后刷新上下文使用情况
        if (entry.connection) {
          this.refreshContextUsage(entry, entry.connection);
        }
        break;
      case 'compaction-error':
        // info 上下文压缩错误
        entry.compacting = false;
        break;
      case 'context-usage':
        // info 持久化上下文使用情况（此处仅记录日志，无持久化存储）
        logger.info('[AgentSessionRuntimeService] 上下文使用情况更新', {
          sessionId: entry.sessionId,
          usage: event.usage,
        });
        break;
      case 'supported-commands':
        // info 持久化支持的命令列表（此处仅记录日志，无持久化存储）
        logger.info('[AgentSessionRuntimeService] 支持的命令列表更新', {
          sessionId: entry.sessionId,
          commands: event.commands,
        });
        break;
      case 'error': {
        // info 捕获轮次 ID（terminalListener 触发 markTurnTerminal 清理前）
        const errorTurnId = entry.currentTurn?.turnId;
        // info 通知 trace 监听器
        if (entry.currentTurn) {
          entry.traceFlushListener?.onError?.(
            entry.sessionId,
            entry.currentTurn.turnId,
            event.error,
          );
        }
        // info 处理错误事件
        if (entry.currentTurn) {
          entry.currentTurn.terminalStatus = 'error';
          try {
            (
              entry.currentTurn as unknown as {
                controller?: ReadableStreamDefaultController<UIMessageChunk>;
              }
            ).controller?.error(event.error ?? new Error('运行时错误'));
          } catch {
            // info 忽略已关闭的 controller 错误
          }
          // info 如果有累积内容，也保存消息
          this.saveAssistantMessage(entry);
          // info 持久化错误消息
          entry.persistenceListener?.flush().catch(() => {});
          entry.persistenceListener?.reset();
        }
        // info 通过 StreamManager 广播错误事件（currentTurn 仍有效，executionId 正确）
        this.broadcastErrorViaStreamManager(entry, event.error);
        // info 最后通知 terminal listener 触发 markTurnTerminal('error') 收口
        if (errorTurnId) {
          entry.terminalListener?.onTurnError(
            entry.sessionId,
            errorTurnId,
            event.error,
          );
        }
        break;
      }
    }
  }

  // info ============ StreamManager 广播辅助方法 ============

  // info 构建执行单元 ID（与 AgentChatContextProvider 保持一致）
  private getStreamExecutionId(entry: AgentSessionRuntimeEntry): string {
    return entry.currentTurn
      ? `agent-turn-${entry.currentTurn.turnId}`
      : 'default';
  }

  // info 通过 StreamManager 广播 chunk 到所有监听器
  // info 将 UIMessageChunk 转换为 ChatChunk 后广播，转换失败的 chunk 跳过广播
  private broadcastChunkViaStreamManager(
    entry: AgentSessionRuntimeEntry,
    chunk: UIMessageChunk,
  ): void {
    const chatChunk = convertUIMessageChunkToChatChunk(chunk);
    if (!chatChunk) return;

    const topicId = buildAgentSessionTopicId(entry.sessionId);
    const executionId = this.getStreamExecutionId(entry);

    getStreamManager().broadcastChunk(topicId, executionId, {
      topicId,
      executionId,
      chunk: chatChunk,
    });
  }

  // info 通过 StreamManager 广播轮次完成事件
  private broadcastDoneViaStreamManager(entry: AgentSessionRuntimeEntry): void {
    const topicId = buildAgentSessionTopicId(entry.sessionId);
    const executionId = this.getStreamExecutionId(entry);

    void getStreamManager()
      .broadcastDone(topicId, {
        topicId,
        executionId,
        finalMessage: { role: 'assistant', content: '' },
      })
      .catch((error) => {
        logger.warn('[AgentSessionRuntimeService] broadcastDone 失败', {
          sessionId: entry.sessionId,
          error,
        });
      });
  }

  // info 通过 StreamManager 广播 steer 边界（暂停事件）
  private broadcastPausedViaStreamManager(
    entry: AgentSessionRuntimeEntry,
  ): void {
    const topicId = buildAgentSessionTopicId(entry.sessionId);
    const executionId = this.getStreamExecutionId(entry);

    void getStreamManager()
      .broadcastPaused(topicId, {
        topicId,
        executionId,
        finalMessage: { role: 'assistant', content: '' },
      })
      .catch((error) => {
        logger.warn('[AgentSessionRuntimeService] broadcastPaused 失败', {
          sessionId: entry.sessionId,
          error,
        });
      });
  }

  // info 通过 StreamManager 广播错误事件
  private broadcastErrorViaStreamManager(
    entry: AgentSessionRuntimeEntry,
    error: unknown,
  ): void {
    const topicId = buildAgentSessionTopicId(entry.sessionId);
    const executionId = this.getStreamExecutionId(entry);

    const errorObj =
      error instanceof Error ? error : new Error(String(error ?? '运行时错误'));

    void getStreamManager()
      .broadcastError(topicId, {
        topicId,
        executionId,
        error: errorObj,
      })
      .catch((broadcastError) => {
        logger.warn('[AgentSessionRuntimeService] broadcastError 失败', {
          sessionId: entry.sessionId,
          error: broadcastError,
        });
      });
  }

  // info 创建持久化监听器
  // info 为当前入口创建一个 AgentSessionSqliteBackend 实例
  // info 用于在轮次结束时持久化 assistant 消息
  private createPersistenceListener(): PersistenceBackend {
    return new AgentSessionSqliteBackend();
  }

  // info 创建 Trace 刷新监听器
  // info 在轮次结束时刷新 trace span 到磁盘（best-effort，失败仅记录日志）
  private createTraceFlushListener(): TraceFlushListener {
    return {
      onTurnComplete: (sessionId: string, turnId: string) => {
        logger.info('[AgentSessionRuntimeService] 轮次 trace 完成', {
          sessionId,
          turnId,
        });
        // info best-effort 刷新 trace span 到磁盘
        const topicId = buildAgentSessionTopicId(sessionId);
        try {
          const nodeTraceService = getNodeTraceService();
          if (nodeTraceService.isInitialized()) {
            void nodeTraceService.flushSpans(topicId).catch((error) => {
              logger.warn('[AgentSessionRuntimeService] 刷新 trace span 失败', {
                sessionId,
                turnId,
                error,
              });
            });
          }
        } catch {
          // info NodeTraceService 未初始化，跳过刷新
        }
      },
      onError: (sessionId: string, turnId: string, error: unknown) => {
        logger.warn('[AgentSessionRuntimeService] 轮次 trace 错误', {
          sessionId,
          turnId,
          error,
        });
        // info 错误时也尝试刷新 trace span（保留错误现场）
        const topicId = buildAgentSessionTopicId(sessionId);
        try {
          const nodeTraceService = getNodeTraceService();
          if (nodeTraceService.isInitialized()) {
            void nodeTraceService.flushSpans(topicId).catch((flushError) => {
              logger.warn(
                '[AgentSessionRuntimeService] 错误后刷新 trace span 失败',
                {
                  sessionId,
                  turnId,
                  error: flushError,
                },
              );
            });
          }
        } catch {
          // info NodeTraceService 未初始化，跳过刷新
        }
      },
    };
  }

  // info 创建终端监听器
  // info 在轮次结束时通知外部监听器触发 markTurnTerminal
  private createTerminalListener(): AgentSessionRuntimeTerminalListener {
    return {
      onTurnComplete: (sessionId: string, turnId: string) => {
        logger.info('[AgentSessionRuntimeService] 轮次完成', {
          sessionId,
          turnId,
        });
        // 调用 markTurnTerminal 标记轮次完成
        this.markTurnTerminal(sessionId, 'success');
      },
      onTurnPaused: (sessionId: string, turnId: string) => {
        logger.info('[AgentSessionRuntimeService] 轮次暂停', {
          sessionId,
          turnId,
        });
        // 调用 markTurnTerminal 标记轮次暂停
        this.markTurnTerminal(sessionId, 'paused');
      },
      onTurnError: (sessionId: string, turnId: string, error: unknown) => {
        logger.warn('[AgentSessionRuntimeService] 轮次错误', {
          sessionId,
          turnId,
          error,
        });
        // 调用 markTurnTerminal 标记轮次错误
        this.markTurnTerminal(sessionId, 'error');
      },
    };
  }

  // info 保存 assistant 消息
  // info 将当前轮次累积的 assistant 消息内容持久化到数据库
  // info 持久化失败不影响主流程，使用 try-catch 包裹
  private saveAssistantMessage(entry: AgentSessionRuntimeEntry): void {
    const turn = entry.currentTurn;
    const content = entry.assistantMessageContent;
    const backend = entry.persistenceBackend;

    // info 没有轮次、没有内容或没有后端时跳过
    if (!turn || !content || !backend) {
      return;
    }

    // 构建语义时间数据
    const timings = {
      firstTextAt: entry.firstTextAt,
      reasoningStartedAt: entry.reasoningStartedAt,
      reasoningEndedAt: entry.reasoningEndedAt,
      toolCallStartedAt: entry.toolCallStartedAt,
      toolCallEndedAt: entry.toolCallEndedAt,
      streamingStartedAt: entry.streamingStartedAt,
      streamingEndedAt: Date.now(),
    };

    const message: AgentSessionMessageEntity = {
      sessionId: entry.sessionId,
      topicId: entry.topicId,
      turnId: turn.turnId,
      role: 'assistant',
      content,
      // info 写入容器级 traceId 用于关联 trace span
      traceId: entry.sessionTraceId,
      createdAt: Date.now(),
    };

    // info 异步持久化，不阻塞主流程
    (backend as AgentSessionSqliteBackend)
      .saveMessageWithTimings(message, timings)
      .catch((error) => {
        logger.warn('[AgentSessionRuntimeService] 持久化 assistant 消息失败', {
          sessionId: entry.sessionId,
          turnId: turn.turnId,
          error,
        });
      });

    // info 保存后清除累积内容，防止重复持久化
    entry.assistantMessageContent = undefined;
  }

  // info 标记轮次为已接收（admitTurn）
  // info 将当前轮次标记为已接收，表示轮次已准备好由驱动处理
  private admitTurn(entry: AgentSessionRuntimeEntry): void {
    const turn = entry.currentTurn;
    if (!turn || turn.admitted) return;

    // info 标记为已接收
    turn.admitted = true;

    // info 获取当前连接并发送用户消息
    const connection = entry.connection;
    if (connection) {
      // info 通过驱动发送用户消息
      void connection
        .send({
          message: turn.userMessage,
          systemReminder: entry.steerMessageIds?.has(turn.turnId) === true,
        })
        .catch((error) => {
          logger.warn('[AgentSessionRuntimeService] 发送用户消息失败', {
            sessionId: entry.sessionId,
            error,
          });
        });

      // info 启动驱动的查询循环
      void connection.runQueryLoop().catch((error) => {
        logger.warn('[AgentSessionRuntimeService] 查询循环异常', {
          sessionId: entry.sessionId,
          error,
        });
      });
    }

    logger.info('[AgentSessionRuntimeService] 轮次已接收', {
      sessionId: entry.sessionId,
      turnId: turn.turnId,
    });
  }

  // info 调度下一个轮次
  // info 使用 queueMicrotask 延迟执行 startNextTurn
  private scheduleNextTurn(entry: AgentSessionRuntimeEntry): void {
    if (entry.startingNextTurn) return;
    entry.startingNextTurn = true;

    queueMicrotask(() => {
      this.startNextTurn(entry);
    });
  }

  // info 开始下一个轮次
  // info 从 pendingTurns 弹出消息，创建新轮次，打开轮次流
  private startNextTurn(entry: AgentSessionRuntimeEntry): void {
    try {
      // info 重置状态
      entry.startingNextTurn = false;

      // info 从 pendingTurns 弹出下一个消息
      const pendingTurn = entry.pendingTurns.shift();
      if (!pendingTurn) {
        // info 没有待处理的消息，进入空闲状态
        if (!entry.currentTurn) {
          entry.status = 'idle';
          this.refreshIdleTimer(entry);
        }
        return;
      }

      // info 创建新轮次
      const turnId = generateUUID();
      const turn: AgentSessionTurn = {
        turnId,
        userMessage: pendingTurn.message,
        admitted: false,
        terminalStatus: undefined,
        activeToolIds: new Set(),
        headless: false,
      };

      entry.currentTurn = turn;
      entry.status = 'active';

      // info 创建 trace 子 span
      entry.currentTurnTrace = this.startRuntimeRootSpan(entry);

      // info 打开轮次流
      const stream = this.openTurnStream(entry.sessionId);
      // info 消费流（防止流泄漏）
      void this.consumeStream(stream).catch((error) => {
        logger.warn('[AgentSessionRuntimeService] 轮次流消费异常', {
          sessionId: entry.sessionId,
          error,
        });
      });

      logger.info('[AgentSessionRuntimeService] 开始下一个轮次', {
        sessionId: entry.sessionId,
        turnId,
      });
    } catch (error) {
      logger.warn('[AgentSessionRuntimeService] 启动下一个轮次失败', {
        sessionId: entry.sessionId,
        error,
      });
      entry.startingNextTurn = false;
    }
  }

  // info 调度延续轮次（A2）
  // info 当 rolling 状态下 markTurnTerminal 收到 'success' 时调用
  // info 使用 queueMicrotask 延迟执行 startContinuationTurn
  private scheduleContinuationTurn(entry: AgentSessionRuntimeEntry): void {
    if (entry.startingNextTurn) return;
    entry.startingNextTurn = true;

    queueMicrotask(() => {
      try {
        this.startContinuationTurn(entry);
      } catch (error) {
        logger.warn('[AgentSessionRuntimeService] 延续轮次启动失败', {
          sessionId: entry.sessionId,
          error,
        });
      } finally {
        entry.startingNextTurn = false;
      }
    });
  }

  // info 开始延续轮次（A2）
  // info 在 steer-boundary 后创建新的轮次，预接收（admitted = true）以避免重复发送 steer 消息
  // info 创建的流会回放 rollBuffer 中的 post-steer 块
  private startContinuationTurn(entry: AgentSessionRuntimeEntry): void {
    try {
      // info 获取滚动消息
      const steerMessage = entry.rollSteerInputs?.[0]?.message ?? '继续';
      const headless = entry.rollHeadless === true;

      // info 清理滚动状态（rollBuffer 保留用于回放）
      entry.rollSteerInputs = undefined;
      entry.rollHeadless = undefined;

      // info 创建新轮次（A2），预标记为已接收（admitted = true）
      // info steer 已经通过 redirect 发送到驱动，不需要再次 admitTurn
      const turnId = generateUUID();
      const turn: AgentSessionTurn = {
        turnId,
        userMessage: steerMessage,
        admitted: true,
        terminalStatus: undefined,
        activeToolIds: new Set(),
        headless,
      };

      entry.currentTurn = turn;
      entry.status = 'active';

      // info 创建 trace 子 span（A2 延续轮次）
      entry.currentTurnTrace = this.startRuntimeRootSpan(entry);

      // info 打开轮次流，在 start 中设置 controller 并回放缓冲区
      const stream = new ReadableStream<UIMessageChunk>({
        start: (controller) => {
          // info 设置当前轮次的 controller
          (
            turn as unknown as {
              controller: ReadableStreamDefaultController<UIMessageChunk>;
            }
          ).controller = controller;
          // info 回放滚动缓冲区中的 post-steer 块
          this.flushRollBuffer(entry, turn);
        },
        cancel: () => {
          // info 流被取消时关闭当前轮次
          if (entry.currentTurn === turn) {
            turn.terminalStatus = 'paused';
          }
        },
      });

      // info 消费流（防止流泄漏）
      void this.consumeStream(stream).catch((error) => {
        logger.warn('[AgentSessionRuntimeService] 延续轮次流消费异常', {
          sessionId: entry.sessionId,
          error,
        });
      });

      logger.info('[AgentSessionRuntimeService] 开始延续轮次 A2', {
        sessionId: entry.sessionId,
        turnId,
      });
    } catch (error) {
      logger.warn('[AgentSessionRuntimeService] 开始延续轮次失败', {
        sessionId: entry.sessionId,
        error,
      });
      // info 放弃滚动，回退到正常终端状态
      entry.rolling = false;
      entry.rollBuffer = undefined;
      this.markTurnTerminal(entry.sessionId, 'error');
    }
  }

  // info 回放滚动缓冲区
  // info 将 rollBuffer 中的 post-steer 块依次入队到延续轮次的 controller
  // info 回放完成后清除缓冲区并重置 rolling 状态
  private flushRollBuffer(
    entry: AgentSessionRuntimeEntry,
    turn: AgentSessionTurn,
  ): void {
    if (!entry.rolling || entry.currentTurn !== turn) return;
    const buffered = entry.rollBuffer ?? [];
    entry.rolling = false;
    entry.rollBuffer = undefined;
    for (const chunk of buffered) {
      try {
        (
          turn as unknown as {
            controller?: ReadableStreamDefaultController<UIMessageChunk>;
          }
        ).controller?.enqueue(chunk);
      } catch {
        // info 忽略已关闭的 controller 错误
      }
    }
  }

  // info 消费流（防止流泄漏，确保流被完全读取）
  // eslint-disable-next-line no-constant-condition
  private async consumeStream(
    stream: ReadableStream<UIMessageChunk>,
  ): Promise<void> {
    const reader = stream.getReader();
    try {
      // eslint-disable-next-line no-constant-condition
      while (true) {
        const { done } = await reader.read();
        if (done) break;
      }
    } finally {
      reader.releaseLock();
    }
  }

  // info 刷新上下文使用情况
  private refreshContextUsage(
    entry: AgentSessionRuntimeEntry,
    driver: AgentRuntimeDriverInstance,
  ): void {
    void driver
      .getContextUsage()
      .then((usage: Record<string, unknown> | null) => {
        if (usage) {
          logger.info('[AgentSessionRuntimeService] 上下文使用情况', {
            sessionId: entry.sessionId,
            usage,
          });
        }
      })
      .catch((error) => {
        logger.warn('[AgentSessionRuntimeService] 获取上下文使用情况失败', {
          sessionId: entry.sessionId,
          error,
        });
      });
  }

  // info 刷新支持的命令列表
  private refreshSupportedCommands(
    entry: AgentSessionRuntimeEntry,
    driver: AgentRuntimeDriverInstance,
  ): void {
    void driver
      .getSupportedCommands()
      .then((commands) => {
        if (commands) {
          logger.info('[AgentSessionRuntimeService] 支持的命令列表', {
            sessionId: entry.sessionId,
            commands,
          });
        }
      })
      .catch((error) => {
        logger.warn('[AgentSessionRuntimeService] 获取支持的命令列表失败', {
          sessionId: entry.sessionId,
          error,
        });
      });
  }

  // info 刷新支持的命令（通过 sessionId 查找入口）
  // info 在预热连接后，刷新 slash command 目录
  // info 确保用户能使用最新的命令列表
  private async refreshSupportedCommandsForSession(
    sessionId: string,
  ): Promise<void> {
    const entry = this.entries.get(sessionId);
    if (!entry?.connection) return;

    try {
      const commands = await entry.connection.getSupportedCommands();
      logger.info('[AgentSessionRuntimeService] 已刷新支持的命令', {
        sessionId,
        commandCount: commands?.length ?? 0,
      });
    } catch (error) {
      logger.warn('[AgentSessionRuntimeService] 刷新命令失败', {
        sessionId,
        error,
      });
    }
  }

  // info 获取入口数量
  getEntryCount(): number {
    return this.entries.size;
  }

  // info 使模型清空的入口失效
  // info 当模型被清空时，暂停运行中的 turn
  // info 防止使用已清除的模型继续对话
  invalidateModelClearedEntry(sessionId: string): void {
    const entry = this.entries.get(sessionId);
    if (!entry) return;

    if (entry.status === 'active' && entry.currentTurn) {
      logger.info('[AgentSessionRuntimeService] 模型已清空，暂停轮次', {
        sessionId,
        turnId: entry.currentTurn.turnId,
      });

      // info 结束 trace span
      if (entry.currentTurnTrace) {
        entry.currentTurnTrace.end('error');
        entry.currentTurnTrace = undefined;
      }

      // 标记为错误
      entry.currentTurn.terminalStatus = 'error';
      entry.currentTurn = null;
      entry.status = 'idle';
      entry.lastTerminalStatus = 'error';
    }
  }

  // info ============ 内部方法 ============

  // info 刷新空闲超时定时器
  private refreshIdleTimer(entry: AgentSessionRuntimeEntry): void {
    this.clearIdleTimer(entry);

    entry.idleTimer = setTimeout(() => {
      logger.info('[AgentSessionRuntimeService] 空闲超时，关闭会话', {
        sessionId: entry.sessionId,
      });
      this.closeSession(entry.sessionId);
    }, DEFAULT_IDLE_TTL_MS);

    if (entry.idleTimer && typeof entry.idleTimer.unref === 'function') {
      entry.idleTimer.unref();
    }
  }

  // info 清除空闲超时定时器
  private clearIdleTimer(entry: AgentSessionRuntimeEntry): void {
    if (entry.idleTimer) {
      clearTimeout(entry.idleTimer);
      entry.idleTimer = undefined;
    }
  }

  // info 清扫外部会话文件
  private sweeping = false;
  private async sweepExternalSessionFiles(): Promise<void> {
    if (this.sweeping) return;
    this.sweeping = true;

    try {
      // info 构建活跃会话索引
      const liveEntryTokens = new Set<string>();
      for (const entry of this.entries.values()) {
        if (entry.lastResumeToken) {
          liveEntryTokens.add(entry.lastResumeToken);
        }
      }

      const live: AgentSessionLiveIndex = {
        isSessionLive: (sessionId: string) => this.entries.has(sessionId),
        isResumeTokenLive: (token: string) => liveEntryTokens.has(token),
      };

      // info 清扫会话文件
      const configRoot = process.env.CLAUDE_CONFIG_DIR || '';
      if (configRoot) {
        const cleaned = await sweepClaudeSessionFiles(configRoot, {
          liveIndex: live,
        });
        if (cleaned > 0) {
          logger.info('[AgentSessionRuntimeService] 会话文件清扫完成', {
            cleaned,
          });
        }
      }
    } catch (error) {
      logger.warn('[AgentSessionRuntimeService] 会话文件清扫失败', { error });
    } finally {
      this.sweeping = false;
    }
  }

  // info 清扫系统 workspace 目录
  // info 清理不再活跃的会话对应的系统 workspace 目录
  // info 防止磁盘空间被废弃的 workspace 占用
  private sweepSystemWorkspaceDirectories(): void {
    const liveSessionIds = new Set(this.entries.keys());
    // info 构建活跃 resume token 索引，避免清扫误删仍被其他会话引用的 token 文件
    const liveResumeTokens = new Set<string>();
    for (const entry of this.entries.values()) {
      if (entry.lastResumeToken) {
        liveResumeTokens.add(entry.lastResumeToken);
      }
    }
    let removedCount = 0;

    // 遍历所有入口，检查是否有不再活跃的 workspace 需要清理
    for (const [sessionId, entry] of this.entries.entries()) {
      if (entry.status === 'idle' && !entry.connection && !entry.currentTurn) {
        // 清理可能残留的 workspace 文件
        try {
          // 清理会话文件清扫
          void sweepClaudeSessionFiles(process.env.CLAUDE_CONFIG_DIR || '', {
            liveIndex: {
              isSessionLive: (id: string) => liveSessionIds.has(id),
              isResumeTokenLive: (token: string) => liveResumeTokens.has(token),
            },
            dryRun: false,
          }).then((count) => {
            if (count > 0) {
              logger.info(
                '[AgentSessionRuntimeService] 已清扫 workspace 文件',
                {
                  sessionId,
                  count,
                },
              );
            }
          });
          removedCount++;
        } catch (error) {
          logger.warn('[AgentSessionRuntimeService] 清扫 workspace 目录失败', {
            sessionId,
            error,
          });
        }
      }
    }

    if (removedCount > 0) {
      logger.info('[AgentSessionRuntimeService] 系统 workspace 目录清扫完成', {
        removedCount,
      });
    }
  }

  // info 释放所有资源
  dispose(): void {
    // info 清除清扫定时器
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }

    // info 关闭所有会话
    for (const sessionId of this.entries.keys()) {
      // info 清除持久化的 resumeToken，防止进程重启后使用过期 token
      getAgentSessionMessageService()
        .clearRuntimeResumeToken(sessionId)
        .catch(() => {
          // info dispose 期间吞错
        });
      this.closeSession(sessionId);
    }

    logger.info('[AgentSessionRuntimeService] 服务已释放');
  }
}
