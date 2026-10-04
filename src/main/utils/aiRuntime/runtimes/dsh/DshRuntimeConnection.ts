// info DSH 运行时连接 — 单个 dsh agent 会话的完整生命周期管理
// info 职责：composition 生成与子进程拉起、bridge 控制面、工具桥投影、
// info 通知泵（主流 + 子代理流）、策略热更新（reconcile）、上下文用量查询
// info 事件经回调（onChunk/onEvent）转发到服务层（推模式）

import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  BRIDGE_SOCKET_ENV,
  BRIDGE_TOKEN_ENV,
  type BridgePermissionMode,
  type BridgePolicy,
} from '@yuan-platform/dsh-bridge';
import type { TokenUsage } from '@deepseek-ai/dsh-llm';
import type { HarnessClient, NotificationSubscription } from '@deepseek-ai/dsh-sdk-client';
import type { SessionEvent, TurnEndReason } from '@deepseek-ai/dsh-session';
import { app } from 'electron';

import { mergeBinaryExecutionEnv } from '../../../binary/binaryEnv';
import { aiLogger } from '../../../logger';
import { ensureAgentDataDirectory, getAgentsDataRoot } from '../../agents/agentDataDirectory';
import { buildAgentMcpServers } from '../agentMcpServers';
import type { McpServerConfig } from '../../mcp/types';
import {
  type DshBuiltinToolDescriptor,
  getDshRuntimeBuiltinTools,
} from '../../../../../shared/ai/dshBuiltinTools';
import type { RuntimeEventExt } from '../claudeCode/types';

import { buildDshCompositionYaml, resolveDshRuntimeBinPath } from './compositionBuilder';
import { DshBridgeServer } from './DshBridgeServer';
import { buildDshMcpToolBridge, type DshMcpToolBridge } from './DshMcpToolBridge';
import { DshSubagentCoordinator, type DshSubagentSink, type DshTaskEdge } from './dshChildFlow';
import { DshAutoCompaction } from './dshSessionMaintenance';
import { deriveDshConnectionFacts, computeDshConnectionSignature } from './dshConnectionSignature';
import { loadDshSdk } from './dshSdk';
import { DshStreamAdapter, type DshInvocationMetrics } from './dshStreamAdapter';
import { DshTraceRecorder } from './dshTrace';
import { resolveDshBunRuntime } from './bunRuntime';
import type { DshProviderInjection } from './modelInjection';

// info 日志实例
const logger = aiLogger;

// info DSH API Key 环境变量（密钥经子进程 env 注入，绝不写入 composition）
const DSH_API_KEY_ENV = 'YUAN_DSH_API_KEY';

// info yuan 管理的 DSH home 目录名（userData/dsh）
const DSH_ROOT_DIR = 'dsh';

// info dsh 内置工具描述符（按平台）
const DSH_TOOL_DESCRIPTORS: readonly DshBuiltinToolDescriptor[] = getDshRuntimeBuiltinTools(process.platform);
// info 只读类工具（plan 模式与审批策略输入）
const DSH_READ_TOOLS = DSH_TOOL_DESCRIPTORS.filter((tool) => tool.permissionClass === 'read').map((tool) => tool.name);
// info 编辑类工具
const DSH_EDIT_TOOLS = DSH_TOOL_DESCRIPTORS.filter((tool) => tool.permissionClass === 'edit').map((tool) => tool.name);
// info 无风险等级且审批为 auto 的内置工具（todo_write 等）— 仅会话日志侧效应，直接放行
const DSH_AUTO_APPROVED_BUILTIN_TOOLS = DSH_TOOL_DESCRIPTORS.filter(
  (tool) => tool.approval === 'auto' && tool.permissionClass === undefined,
).map((tool) => tool.name);
// info plan 模式下仍可执行的内置工具（描述符显式 opt-in）
const DSH_PLAN_SAFE_BUILTIN_TOOLS = DSH_TOOL_DESCRIPTORS.filter((tool) => tool.planSafe).map((tool) => tool.name);
// info 内置工具别名表（小写名 → 规范名）
const DSH_BUILTIN_TOOL_ALIASES = new Map(DSH_TOOL_DESCRIPTORS.map((tool) => [tool.name.toLowerCase(), tool.name]));
// info shell 工具规范名（平台相关）
const DSH_SHELL_TOOL_NAME = DSH_TOOL_DESCRIPTORS.find((tool) => tool.category === 'shell')?.name;
if (DSH_SHELL_TOOL_NAME) {
  DSH_BUILTIN_TOOL_ALIASES.set('bash', DSH_SHELL_TOOL_NAME);
  DSH_BUILTIN_TOOL_ALIASES.set('pwsh', DSH_SHELL_TOOL_NAME);
}

// info 连接输出目标（回调式转发，由服务层或驱动适配器实现）
export interface DshConnectionEmitTarget {
  // info 推送一个流式 chunk
  emitChunk(chunk: import('ai').UIMessageChunk): void;
  // info 推送一个运行时事件
  emitEvent(event: RuntimeEventExt): void;
  // info 推送一个错误
  emitError(error: Error): void;
}

// info DSH 连接构造输入
export interface DshRuntimeConnectionInput {
  // info 会话 ID（同时充当 dsh session id 与 resume token）
  sessionId: string;
  // info Agent ID
  agentId: string;
  // info 工作目录
  workspacePath: string;
  // info 已解析的 provider 注入（模型/密钥/端点冻结快照）
  injection: DshProviderInjection;
  // info 初始权限模式
  permissionMode: string;
  // info 初始禁用工具列表
  disabledTools?: string[];
  // info 初始系统提示词（空串保持原生人格）
  systemPrompt?: string;
  // info 技能目录白名单
  skillDirs?: string[];
  // info 可选官方插件追加条目（specifier 经预打包白名单校验，composition 生成时合并）
  extraPlugins?: ReadonlyArray<{
    id: string;
    specifier?: import('@yuan-platform/dsh-bridge').DshRuntimeEntrySpecifier;
    fileUrl?: string;
    config?: Record<string, unknown>;
  }>;
  // info MCP 服务器配置集合（挂载到工具桥）
  mcpConfigs?: McpServerConfig[];
  // info 恢复令牌（冷启动恢复；dsh 语义下与 sessionId 一致时为 no-op）
  resumeToken?: string;
  // info 事件转发目标
  emit: DshConnectionEmitTarget;
  // info ask 时解析响应方可用性（审批可用性）
  getInteractionState: () => { userResponse: 'stream' | 'message' | 'unavailable' };
}

// info DSH 运行时连接类
export class DshRuntimeConnection {
  // info 连接代际（composition 文件名后缀，隔离重建）
  private readonly generation = randomUUID();
  // info 已记账的调用 ID 集合（防重复）
  private readonly committedInvocationIds = new Set<string>();
  // info 流适配器（session.event → UIMessageChunk）
  private readonly adapter: DshStreamAdapter;
  // info 自动压缩维护器（轮次后阈值检查 + 溢出恢复，宿主侧 backstop 防线）
  private readonly maintenance: DshAutoCompaction;
  // info 子代理协调器
  private readonly subagents: DshSubagentCoordinator;
  // info bridge 服务端
  private bridge?: DshBridgeServer;
  // info MCP 工具桥
  private toolBridge?: DshMcpToolBridge;
  // info trace 录制器
  private traceRecorder?: DshTraceRecorder;
  // info SDK 客户端
  private client?: HarnessClient;
  // info 通知订阅
  private subscription?: NotificationSubscription;
  // info composition 文件路径
  private compositionPath?: string;
  // info 已发出的 resume token
  private resumeToken?: string;
  // info 是否已关闭
  private closed = false;
  // info 当前轮次是否活跃
  private turnActive = false;
  // info 宿主轮次单调标识（子项打开时固定，保证不跨流）
  private turnEpoch = 0;
  // info 连接冻结的模型 ID
  private modelId = '';
  // info 连接冻结的上下文窗口
  private contextWindow = 0;
  // info 工作目录
  private workspacePath = '';
  // info Agent 数据目录
  private agentDataPath = '';
  // info 实时权限模式（bridge 热补丁）
  private permissionMode: BridgePermissionMode = 'default';
  // info runtime 已提交的 plan/mode 翻转覆盖层
  private runtimePlanActive?: boolean;
  // info 禁用工具集合
  private disabledTools = new Set<string>();
  // info spawn 冻结的连接签名
  private connectionSignature?: string;
  // info reconcile 串行链
  private reconcileChain: Promise<unknown> = Promise.resolve();

  // info 构造函数
  constructor(private readonly input: DshRuntimeConnectionInput) {
    this.resumeToken = input.resumeToken;
    this.permissionMode = toBridgePermissionMode(input.permissionMode);
    this.disabledTools = normalizeDisabledTools(input.disabledTools);
    this.modelId = input.injection.modelId;
    this.contextWindow = input.injection.modelConfig.contextWindow;
    this.workspacePath = input.workspacePath;
    this.adapter = new DshStreamAdapter({
      enqueue: (chunk) => {
        this.subagents.noteMainChunk(chunk);
        this.input.emit.emitChunk(chunk);
      },
      onAssistantUsage: (info) => this.recordProviderInvocation(info),
      onTurnEnd: (reason) => this.handleTurnEnd(reason),
      onCompaction: (event) => {
        // info 压缩生命周期先喂维护器（in-flight 状态机）再转发宿主
        this.maintenance.handleCompactionEvent(event);
        this.input.emit.emitEvent(event);
      },
      onApiRetry: (retry) => this.input.emit.emitEvent({ type: 'api-retry', data: retry }),
      onAutonomousTurnState: (state) => {
        // info 目标轮次等同活跃轮次：策略切换等待空闲边界
        if (state === 'started') this.markTurnActive();
        this.input.emit.emitEvent({ type: 'autonomous-turn-state', data: { state } });
      },
      onPlanMode: (active) => this.handlePlanModeFold(active),
    });
    this.subagents = new DshSubagentCoordinator(input.sessionId, this.buildSubagentSink());
    this.maintenance = new DshAutoCompaction({
      getContextUsage: () => this.getContextUsage(),
      getContextWindow: () => this.contextWindow,
      runCompact: () => this.dispatchMaintenanceCompact(),
      isTurnActive: () => this.turnActive,
      onNotice: (text) => this.pushCommandOutput(text),
    });
  }

  // info bridge 事件入口 — stream 呈现的审批若工具块未落地先物化其 tool part
  private emitBridgeEvent(event: RuntimeEventExt): void {
    if (event.type === 'tool-approval-request') {
      const data = event.data as
        | { presentation?: string; toolCallId?: string; toolName?: string; input?: Record<string, unknown> }
        | undefined;
      if (data?.presentation === 'stream' && data.toolCallId && data.toolName) {
        this.adapter.ensureToolCall(data.toolCallId, data.toolName, data.input ?? {});
      }
    }
    this.input.emit.emitEvent(event);
  }

  // info 翻转活跃轮次标记；false→true 边界开启新的宿主轮次标识
  private markTurnActive(): void {
    if (!this.turnActive) this.turnEpoch += 1;
    this.turnActive = true;
  }

  // info 构建子代理 sink（轮次路由 + 后台事件转发）
  private buildSubagentSink(): DshSubagentSink {
    return {
      currentTurnToken: () => (this.turnActive ? this.turnEpoch : null),
      emitFlowChunk: (rootToolCallId, chunk, turnToken) => {
        if (this.closed) return;
        // info 轮次内嵌套内容跟随活跃流（仅本轮打开的项）；
        // info 过期固定标识回退到后台流补丁（其累加器容忍孤儿）
        if (turnToken !== null && turnToken === this.turnEpoch && this.turnActive) {
          this.input.emit.emitChunk(chunk);
        } else {
          this.input.emit.emitEvent({ type: 'background-flow-chunk', data: { rootToolCallId, chunk } });
        }
      },
      emitTaskEvent: (edge: DshTaskEdge, edgeId) => {
        if (this.closed) return;
        this.input.emit.emitEvent({ type: 'background-task-event', data: edge });
        if (this.turnActive) {
          this.input.emit.emitChunk({
            type: 'data-agent-task-event',
            id: `task-${edge.taskId}-${edgeId}`,
            data: edge,
          });
        }
      },
      emitTasks: (tasks) => {
        if (!this.closed) this.input.emit.emitEvent({ type: 'background-tasks', data: { tasks } });
      },
      emitWorkState: (active) => {
        if (!this.closed) this.input.emit.emitEvent({ type: 'background-work-state', data: { active } });
      },
      recordChildUsage: (info) =>
        this.recordProviderInvocation(
          {
            turn: info.turn,
            seq: info.seq,
            usage: info.usage,
            ...(info.model !== undefined ? { model: info.model } : {}),
          },
          info.childSessionId,
        ),
    };
  }

  // info 启动连接（composition 生成 → 工具桥 → bridge → 子进程 → 握手）
  async start(): Promise<this> {
    if (this.input.resumeToken) assertValidDshResumeToken(this.input.resumeToken);
    const injection = this.input.injection;
    this.traceRecorder = new DshTraceRecorder(() => undefined, {
      provider: injection.providerName,
      model: injection.modelId,
    });

    // info yuan 管理的目录布局：userData/dsh 与 userData/agents
    const dshRoot = path.join(app.getPath('userData'), DSH_ROOT_DIR);
    const sessionsRoot = path.join(dshRoot, 'sessions');
    const agentsDataRoot = getAgentsDataRoot();
    this.agentDataPath = await ensureAgentDataDirectory(agentsDataRoot, this.input.agentId);
    const toolResultRoot = path.join(this.agentDataPath, 'tool-results', 'v1', 'objects');

    // info 系统提示词（dsh 渲染时严格插值 {{var}}，破坏开括号避免回合崩溃）
    const persona = (this.input.systemPrompt ?? '').replaceAll('{{', '{ {');

    // info 连接事实签名（reconcile 时判定 rebuild）
    const facts = deriveDshConnectionFacts({
      cwd: this.workspacePath,
      model: injection.modelId,
      systemPrompt: this.input.systemPrompt,
      skills: this.input.skillDirs,
      mcpConfigs: this.input.mcpConfigs,
      env: { [DSH_API_KEY_ENV]: injection.apiKey },
    });
    this.connectionSignature = computeDshConnectionSignature(facts);

    const yaml = buildDshCompositionYaml({
      providerName: injection.providerName,
      api: injection.api,
      baseUrl: injection.baseUrl,
      ...(injection.headers ? { headers: injection.headers } : {}),
      modelConfig: injection.modelConfig,
      workspacePath: this.workspacePath,
      dshRoot,
      sessionsRoot,
      permissionMode: this.permissionMode,
      persona,
      customBase: Boolean(persona),
      skillDirs: this.input.skillDirs ?? [],
      extraPlugins: [
        ...(this.input.extraPlugins ?? []),
        // info yuna 插件市场受信 dsh 插件（磁盘产物 file URL 直引；收集失败降级为无追加）
        ...(await collectTrustedDshPluginFileUrls(this.workspacePath)),
      ],
    });
    this.compositionPath = path.join(dshRoot, 'compositions', `${this.input.sessionId}.${this.generation}.yml`);
    await mkdir(path.dirname(this.compositionPath), { recursive: true });
    await writeFile(this.compositionPath, yaml, { encoding: 'utf8', mode: 0o600 });

    try {
      // info 工具桥：MCP server 投影为 dsh 原生工具（mcp__server__tool）；builtin 按名称挂载，外部 server（stdio/sse/http）经进程内代理桥接
      const mcpConfigs = this.input.mcpConfigs ?? [];
      const mountedServers = new Set(mcpConfigs.map((config) => config.name));
      const toolBridge = await buildDshMcpToolBridge(
        await buildAgentMcpServers({
          mountedServers,
          externalServers: mcpConfigs.filter((config) => !config.isBuiltin),
        }),
        {
          agentsDataRoot,
          toolResultRoot,
        },
      );
      this.toolBridge = toolBridge;

      this.bridge = new DshBridgeServer({
        sessionId: this.input.sessionId,
        emit: (event) => this.emitBridgeEvent(event),
        getInteractionState: this.input.getInteractionState,
        onToolCall: (name, args, signal) => toolBridge.callTool(name, args, signal),
        onSubagentLifecycle: (edge) => this.subagents.handleLifecycle(edge),
      });
      await this.bridge.listen();

      const sdk = await loadDshSdk();
      // info 执行器解析：捆绑 Bun 为唯一执行器（硬失败语义），缺失时 start 失败并提示补齐
      const runtimeExecutable = await resolveDshBunRuntime();
      const dshBin = resolveDshRuntimeBinPath();
      // info SDK 的 env 语义为全量替换（options.env ?? process.env），env 必须自给自足
      // info 0.1.2 起 composition 经 YUAN_DSH_CONFIG 环境变量传入（boot entry 自行读取）
      const client = new sdk.HarnessClient({
        runtimeExecutable,
        // info --no-env-file 阻止 Bun 读取工作区 bunfig/env 文件绕过权限门
        runtimeArgs: ['--no-env-file'],
        dshBin,
        profile: 'yuan',
        // info Bun 在运行时产物目录启动，避免 workspace preload
        processCwd: path.dirname(dshBin),
        env: (() => {
          // info 最小 env：子进程仅能看到托管二进制 PATH、路由密钥、
          // info composition、bridge 与 DSH 隔离目录，凭据面收敛且不受宿主污染变量影响
          // info （全量继承会带入 HTTP_PROXY 等宿主变量，曾致 agent-loop 在 LLM 请求前静默挂起）
          const childEnv: NodeJS.ProcessEnv = {
            PATH: mergeBinaryExecutionEnv(process.env.PATH ?? ''),
            [DSH_API_KEY_ENV]: injection.apiKey,
            [BRIDGE_SOCKET_ENV]: this.bridge.socketPath,
            [BRIDGE_TOKEN_ENV]: this.bridge.authenticationToken,
            DSH_HOME: dshRoot,
            YUAN_DSH_CONFIG: this.compositionPath,
          };
          // info 家目录透传（macOS/Linux 必需；Windows 下通常无 HOME，bun/dsh 走 USERPROFILE）
          if (process.env.HOME !== undefined) childEnv.HOME = process.env.HOME;
          return childEnv;
        })(),
      });
      this.client = client;
      client.start();
      await client.initialize({
        cwd: this.workspacePath,
        provider: injection.providerName,
        model: injection.modelId,
      });
      await this.bridge.whenReady();
      await this.bridge.request('session/open', {
        sessionId: this.input.sessionId,
        provider: injection.providerName,
        model: injection.modelId,
        cwd: this.workspacePath,
        // info 无会话日志时插件将 resume 降级为新建
        resume: Boolean(this.input.resumeToken),
        policy: this.buildPolicy(),
        tools: toolBridge.tools,
      });
      if (this.permissionMode === 'plan') {
        // info 激活 dsh plan 面（提示段 + exit 工具）；已折叠 plan 的恢复日志使其成为 no-op
        this.runtimePlanActive = true;
        await this.bridge.request('plan/set', { sessionId: this.input.sessionId, active: true });
      }
      this.maybeEmitResumeToken();

      const subscription = client.subscribe();
      this.subscription = subscription;
      void this.pumpNotifications(subscription);
      return this;
    } catch (error) {
      await this.disposeRuntime();
      throw error;
    }
  }

  // info 发送用户消息（slash 命令行优先桥接到 ctx.commands）
  async send(message: string, systemReminder = false): Promise<void> {
    const bridge = this.bridge;
    if (!bridge) {
      this.input.emit.emitError(new Error('dsh session is not started'));
      return;
    }
    // info systemReminder 是宿主重排的 steer，绝不是命令行
    if (!systemReminder && isDshCommandLine(message)) {
      const handled = await this.runSlashCommand(bridge, message.trim());
      // info 准入未命中（未知名）— 该行保持普通文本
      if (handled) return;
    }
    this.markTurnActive();
    // info 请求前开启轮次 — 流可能在 socket 结果返回前开始
    this.adapter.beginTurn();
    try {
      await bridge.request('session/prompt', {
        sessionId: this.input.sessionId,
        contentBlocks: [{ type: 'text', text: message }],
      });
    } catch (error) {
      this.turnActive = false;
      this.adapter.abortTurn();
      if (this.closed) return;
      logger.error(`[DshRuntimeConnection] prompt 失败: ${String(error)}`);
      this.input.emit.emitError(error instanceof Error ? error : new Error(String(error)));
    }
  }

  // info 热更新协调：禁用工具立即收紧；权限模式等待空闲边界；spawn 冻结差异由宿主重建
  async reconcile(input: {
    permissionMode: string;
    disabledTools?: string[];
    mcpConfigs?: McpServerConfig[];
    systemPrompt?: string;
    skillDirs?: string[];
  }): Promise<'current' | 'patched' | 'rebuild' | 'failed'> {
    const run = this.reconcileChain.then(
      () => this.reconcileOnce(input),
      () => this.reconcileOnce(input),
    );
    this.reconcileChain = run.catch(() => undefined);
    return run;
  }

  // info 单次协调（串行执行）
  private async reconcileOnce(input: {
    permissionMode: string;
    disabledTools?: string[];
    mcpConfigs?: McpServerConfig[];
    systemPrompt?: string;
    skillDirs?: string[];
  }): Promise<'current' | 'patched' | 'rebuild' | 'failed'> {
    const nextPermissionMode = toBridgePermissionMode(input.permissionMode);
    const sandboxBoundaryChanged = isBypassMode(nextPermissionMode) !== isBypassMode(this.permissionMode);
    // info 模式变化可能改变活跃工具环路的准入，推迟到空闲；
    // info 禁用工具仅收紧策略，立即下发
    const applicablePermissionMode = this.turnActive ? this.permissionMode : nextPermissionMode;
    const nextDisabledTools = normalizeDisabledTools(input.disabledTools);
    const applicableDisabledTools = this.turnActive
      ? new Set([...this.disabledTools, ...nextDisabledTools])
      : nextDisabledTools;
    const policyChanged =
      applicablePermissionMode !== this.permissionMode || !setsEqual(applicableDisabledTools, this.disabledTools);
    const planBoundaryChanged = (applicablePermissionMode === 'plan') !== (this.permissionMode === 'plan');
    this.permissionMode = applicablePermissionMode;
    this.disabledTools = applicableDisabledTools;
    // info 乐观更新：下发的策略先行生效，已提交的 plan/mode 折叠随后确认（或纠正）
    if (planBoundaryChanged) this.runtimePlanActive = applicablePermissionMode === 'plan';

    if (policyChanged) {
      try {
        await this.bridge?.request('policy/update', {
          sessionId: this.input.sessionId,
          policy: this.buildPolicy(),
        });
      } catch (error) {
        // info 失败关闭：插件可能仍在执行旧策略
        logger.error(`[DshRuntimeConnection] 策略更新失败: ${String(error)}`);
        return 'failed';
      }
    }
    if (planBoundaryChanged) {
      try {
        await this.bridge?.request('plan/set', {
          sessionId: this.input.sessionId,
          active: applicablePermissionMode === 'plan',
        });
      } catch (error) {
        // info 失败关闭：提示指引与强制将不一致
        logger.error(`[DshRuntimeConnection] plan 模式切换失败: ${String(error)}`);
        return 'failed';
      }
    }

    // info spawn 冻结维度对比（cwd/model/prompt/skills/mcp/env）
    const facts = deriveDshConnectionFacts({
      cwd: this.workspacePath,
      model: this.input.injection.modelId,
      systemPrompt: input.systemPrompt ?? this.input.systemPrompt,
      skills: input.skillDirs ?? this.input.skillDirs,
      mcpConfigs: input.mcpConfigs ?? this.input.mcpConfigs,
      env: { [DSH_API_KEY_ENV]: this.input.injection.apiKey },
    });
    if (sandboxBoundaryChanged || computeDshConnectionSignature(facts) !== this.connectionSignature) {
      return 'rebuild';
    }
    return policyChanged ? 'patched' : 'current';
  }

  // info 查询上下文占用（插件 ctx.tokenMeter 测量；首次请求前返回 null）
  async getContextUsage(): Promise<Record<string, unknown> | null> {
    const bridge = this.bridge;
    if (!bridge || this.closed) return null;
    let usage;
    try {
      usage = await bridge.requestContextUsage(this.input.sessionId, { timeoutMs: 5_000 });
    } catch (error) {
      logger.warn(`[DshRuntimeConnection] 上下文用量查询失败: ${String(error)}`);
      return null;
    }
    if (usage.totalTokens <= 0) return null;
    const maxTokens = this.contextWindow;
    return {
      totalTokens: usage.totalTokens,
      maxTokens,
      percentage: maxTokens > 0 ? Math.min(100, (usage.totalTokens / maxTokens) * 100) : 0,
      model: this.modelId,
    };
  }

  // info 查询支持的 slash 命令（composition 注册的 /compact + /goal）
  async getSupportedCommands(): Promise<string[]> {
    return ['/compact', '/goal'];
  }

  // info 中断一个可延续子代理的当前轮次（用户权威；不存在的子代理为可接受 no-op）
  async stopTask(taskId: string): Promise<boolean> {
    const bridge = this.bridge;
    if (!bridge || this.closed) return false;
    try {
      await bridge.request(
        'subagent/interrupt',
        { sessionId: this.input.sessionId, childSessionId: taskId },
        { timeoutMs: 5_000 },
      );
      return true;
    } catch (error) {
      logger.warn(`[DshRuntimeConnection] 子代理中断失败: ${String(error)}`);
      return false;
    }
  }

  // info 关闭连接并释放全部资源
  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.maintenance.dispose();
    this.subagents.close();
    this.subscription?.close();
    this.subscription = undefined;
    try {
      await this.bridge?.request('session/cancel', { sessionId: this.input.sessionId }, { timeoutMs: 2_000 });
    } catch (error) {
      logger.warn(`[DshRuntimeConnection] 关闭期间取消失败: ${String(error)}`);
    }
    await this.disposeRuntime();
  }

  // info 尽力拆除（close 与 start 失败清理共用）
  private async disposeRuntime(): Promise<void> {
    this.traceRecorder?.close('dsh connection closed');
    this.traceRecorder = undefined;
    try {
      await this.client?.close();
    } catch (error) {
      logger.warn(`[DshRuntimeConnection] 客户端关闭失败: ${String(error)}`);
    }
    this.client = undefined;
    await this.bridge?.close().catch((error) => logger.warn(`[DshRuntimeConnection] bridge 关闭失败: ${String(error)}`));
    this.bridge = undefined;
    const toolBridge = this.toolBridge;
    this.toolBridge = undefined;
    await toolBridge?.close().catch((error) => logger.warn(`[DshRuntimeConnection] 工具桥关闭失败: ${String(error)}`));
    if (this.compositionPath) {
      await rm(this.compositionPath, { force: true }).catch(() => undefined);
      this.compositionPath = undefined;
    }
  }

  // info 存储模式叠加 runtime 已提交的 plan 折叠
  private effectivePermissionMode(): BridgePermissionMode {
    if (this.runtimePlanActive === true) return 'plan';
    if (this.runtimePlanActive === false && this.permissionMode === 'plan') return 'default';
    return this.permissionMode;
  }

  // info runtime 提交了本连接未推送的 plan/mode 翻转（批准的 exit_plan_mode 或 /plan 命令行）
  private handlePlanModeFold(active: boolean): void {
    if (this.runtimePlanActive === active) return;
    this.runtimePlanActive = active;
    const bridge = this.bridge;
    if (!bridge || this.closed) return;
    // info 刷新失败保留先前策略 — 最坏是过度限制，绝不产生强制缺口
    void bridge
      .request('policy/update', { sessionId: this.input.sessionId, policy: this.buildPolicy() })
      .catch((error) => logger.warn(`[DshRuntimeConnection] plan 模式策略刷新失败: ${String(error)}`));
  }

  // info 构建实时 bridge 策略
  private buildPolicy(): BridgePolicy {
    return {
      permissionMode: this.effectivePermissionMode(),
      disabledTools: [...this.disabledTools],
      // info 工作区优先：插件按 allowedRoots[0] 解析相对工具路径
      allowedRoots: [this.workspacePath, this.agentDataPath],
      readTools: DSH_READ_TOOLS,
      editTools: DSH_EDIT_TOOLS,
      autoApprovedTools: [...DSH_AUTO_APPROVED_BUILTIN_TOOLS],
      approvalRequiredTools: [],
      nonBypassableApprovalTools: [],
      // info plan 模式封闭允许清单：plan-safe 内置工具
      planSafeTools: [...DSH_PLAN_SAFE_BUILTIN_TOOLS],
    };
  }

  // info 通知泵 — 消费 subagent.started 与 session.event，区分主会话与子会话
  private async pumpNotifications(subscription: NotificationSubscription): Promise<void> {
    try {
      for await (const notification of subscription) {
        if (this.closed) return;
        // info 新建准入与 session.event 同管道（先于子事件）；冷恢复不触发 — 由 bridge 生命周期负责
        if (notification.method === 'subagent.started') {
          const params = notification.params as { parentSessionId?: unknown; childSessionId?: unknown };
          if (typeof params?.parentSessionId === 'string' && typeof params?.childSessionId === 'string') {
            this.subagents.handleSdkSubagentStarted(params.parentSessionId, params.childSessionId);
          }
          continue;
        }
        if (notification.method !== 'session.event') continue;
        const params = notification.params as { sessionId?: unknown; event?: unknown };
        if (typeof params?.sessionId !== 'string') continue;
        // info wire 边界处一次性断言（SDK 版本 pin 保证类型可靠）
        const event = params.event as SessionEvent;
        if (params.sessionId !== this.input.sessionId) {
          // info 本进程中其余会话均为后代（或与 started/lifecycle 信号竞态）；协调器先缓冲
          this.subagents.handleChildEvent(params.sessionId, event);
          continue;
        }
        this.traceRecorder?.handleEvent(event);
        this.adapter.handleEvent(event);
      }
    } catch (error) {
      if (this.closed) return;
      logger.error(`[DshRuntimeConnection] 通知流失败: ${String(error)}`);
      this.input.emit.emitError(error instanceof Error ? error : new Error(String(error)));
    }
  }

  // info slash 命令桥接 — 经 bridge 分派到 runtime ctx.commands 注册表
  private async runSlashCommand(bridge: DshBridgeServer, line: string): Promise<boolean> {
    this.markTurnActive();
    let outcome;
    try {
      outcome = await bridge.requestCommand(this.input.sessionId, line);
    } catch (error) {
      this.turnActive = false;
      if (this.closed) return true;
      logger.error(`[DshRuntimeConnection] 命令分派失败: ${String(error)}`);
      this.input.emit.emitError(error instanceof Error ? error : new Error(String(error)));
      return true;
    }
    if (!outcome.handled) {
      this.turnActive = false;
      return false;
    }
    if (outcome.text) this.pushCommandOutput(outcome.text);
    this.turnActive = false;
    this.input.emit.emitEvent({ type: 'turn-complete' });
    return true;
  }

  // info 命令结果是宿主伪造的助手文本 — 绝不到达模型
  private pushCommandOutput(text: string): void {
    const id = `dsh-command-${randomUUID()}`;
    this.input.emit.emitChunk({ type: 'text-start', id });
    this.input.emit.emitChunk({ type: 'text-delta', id, delta: text });
    this.input.emit.emitChunk({ type: 'text-end', id });
  }

  // info 轮次结束处理
  private handleTurnEnd(reason: TurnEndReason): void {
    if (this.closed) return;
    this.turnActive = false;
    switch (reason.kind) {
      case 'completed':
      case 'max-tokens':
        this.input.emit.emitEvent({ type: 'turn-complete' });
        // info 空闲边界：按阈值检查是否需要自动压缩（用户中断路径有意不触发，避免打扰）
        this.maintenance.checkAfterTurn();
        return;
      case 'aborted':
      case 'interrupted':
        // info 仅在拆除/取消期间到达 — 宿主已在结算该轮
        this.input.emit.emitEvent({ type: 'turn-complete' });
        return;
      case 'error': {
        const message = reason.error.message.trim() || 'dsh agent turn failed';
        this.input.emit.emitError(new Error(message));
        // info 错误归类为上下文溢出时触发恢复压缩（backstop）
        this.maintenance.handleTurnError(new Error(message));
        return;
      }
      default:
        // info 'blocked' 与合并扩展类型响亮失败，不让宿主轮次搁浅
        this.input.emit.emitError(new Error(`dsh turn ended: ${reason.kind}`));
    }
  }

  // info 维护器压缩派发（复用 slash 命令路径；返回是否成功派发）
  private async dispatchMaintenanceCompact(): Promise<boolean> {
    const bridge = this.bridge;
    if (!bridge || this.closed) return false;
    return this.runSlashCommand(bridge, '/compact');
  }

  // info 记账一次 provider 调用（dsh token 不相交：billed input = input + cacheRead + cacheWrite）
  private recordProviderInvocation(
    info: {
      turn: number;
      seq: number;
      usage: TokenUsage;
      model?: string;
      metrics?: DshInvocationMetrics;
    },
    sessionId: string = this.input.sessionId,
  ): void {
    if (this.closed) return;
    const requestId = `dsh-agent:${sessionId}:${info.turn}:${info.seq}`;
    if (this.committedInvocationIds.has(requestId)) return;
    this.committedInvocationIds.add(requestId);

    const noCacheTokens = finiteTokenCount(info.usage.inputTokens);
    const cacheReadTokens = finiteTokenCount(info.usage.cacheReadTokens);
    const cacheWriteTokens = finiteTokenCount(info.usage.cacheWriteTokens);
    const inputTokens = noCacheTokens + cacheReadTokens + cacheWriteTokens;
    const outputTokens = finiteTokenCount(info.usage.outputTokens);
    this.input.emit.emitEvent({
      type: 'usage',
      data: {
        invocation: {
          requestId,
          model: info.model?.trim() || this.modelId,
          usage: {
            inputTokens,
            outputTokens,
            totalTokens: inputTokens + outputTokens,
            ...(info.usage.reasoningTokens !== undefined
              ? { reasoningTokens: finiteTokenCount(info.usage.reasoningTokens) }
              : {}),
            noCacheTokens,
            cacheReadTokens,
            cacheWriteTokens,
          },
          ...(info.metrics ? { metrics: info.metrics } : {}),
        },
      },
    });
  }

  // info resume-token = yuan 会话 id = dsh 会话 id（JSONL 后端负责文件路径）
  private maybeEmitResumeToken(): void {
    const token = this.input.sessionId;
    if (token === this.resumeToken) return;
    this.resumeToken = token;
    this.input.emit.emitEvent({ type: 'resume-token', data: { token } });
  }
}

// info 权限模式归一（auto 不被 dsh 支持，回落到全门控 default）
export function toBridgePermissionMode(mode: string | undefined): BridgePermissionMode {
  return mode === 'acceptEdits' || mode === 'bypassPermissions' || mode === 'plan' ? mode : 'default';
}

/**
 * 收集 yuna 插件市场受信 dsh 插件的 file URL 条目（composition 合并用）
 * 信任门控在插件运行态扫描层（collectDshPluginsGated）已过滤，此处仅做路径转换；
 * 失败降级为空列表（无追加），不阻塞连接建立
 */
async function collectTrustedDshPluginFileUrls(
  workspacePath: string | null,
): Promise<Array<{ id: string; fileUrl: string }>> {
  try {
    const { getPluginRuntimeState } = await import('../../ide/plugins/pluginRuntimeService');
    const state = await getPluginRuntimeState(workspacePath);
    return state.dshPlugins.map((plugin) => ({
      id: `yuna-dsh-${plugin.name.toLowerCase()}`,
      fileUrl: pathToFileURL(plugin.entryAbsPath, { windows: process.platform === 'win32' }).href,
    }));
  } catch (error) {
    logger.warn(`[DshRuntimeConnection] 收集受信 dsh 插件失败: ${String(error)}`);
    return [];
  }
}

// info 判断是否 bypass 模式
function isBypassMode(mode: BridgePermissionMode): boolean {
  return mode === 'bypassPermissions';
}

// info 仅对已知 dsh 内置工具做别名归一（遗留大小写与稳定 shell 开关）
// info MCP id 为运行时原生且大小写敏感，原样保留否则硬块会静默漏判
function normalizeDisabledTools(disabledTools: string[] | undefined | null): Set<string> {
  return new Set((disabledTools ?? []).map((tool) => DSH_BUILTIN_TOOL_ALIASES.get(tool.toLowerCase()) ?? tool));
}

// info 集合相等比较
function setsEqual(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
  return left.size === right.size && [...left].every((value) => right.has(value));
}

// info dsh 命令准入手势（parseCommand 形状）：首 token 为 /name
function isDshCommandLine(content: string): boolean {
  return /^\/[a-z][a-z0-9_-]*(?=$|[\t\n\r ])/.test(content.trim());
}

// info token 计数防御（非正有限数归零）
function finiteTokenCount(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

// info 恢复令牌格式守卫（无文件扫描 — JSONL 后端负责路径）；
// info 畸形令牌作为恢复攻击面守卫失败关闭
function assertValidDshResumeToken(resumeToken: string): void {
  if (
    !resumeToken ||
    resumeToken !== path.basename(resumeToken) ||
    !/^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$/.test(resumeToken)
  ) {
    throw new Error('dsh resume token must be a valid session id');
  }
}
