/**
 * cordisEventBus — IDE 关键路径向 cordis 事件总线派发的统一入口。
 *
 * 职责：
 *   1. 把 IDE 生命周期与流式增量投影为 DSH 事件（agent/* / tools/* / skills/change 等）
 *   2. 派发是否发生由「运行时已启动 + 该事件有监听器」双重判定，无监听零开销
 *   3. 监听器异常一律吞掉并记录，绝不影响 IDE 主流程
 *
 * 约束：
 *   - 本模块只做派发，不持有业务状态
 *   - 事件名与派发模式以 `cordisApiCatalog` 的 DSH 目录为准
 */

import { aiLogger } from '../../../../logger';
import { getRootCtx } from './cordisRuntime';
import {
  getDshAgentFacade,
  setDshAgentFacadeStatus,
  type DshAgentStatus,
} from './services/dshSessionCompat';

/** cordis 事件派发的最小结构契约 */
interface CordisEventContext {
  /** 同步派发（emit） */
  emit: (name: string, ...args: unknown[]) => void;
  /** 异步并行派发（parallel） */
  parallel: (name: string, ...args: unknown[]) => Promise<void>;
  /** 串行派发（serial，首个非空返回即停） */
  serial: (name: string, ...args: unknown[]) => Promise<unknown>;
  /** 瀑布派发（waterfall，末位参数为终止续延） */
  waterfall: (name: string, ...args: unknown[]) => Promise<unknown>;
  /** 事件钩子表（判断是否有人监听） */
  events?: { _hooks?: Record<string, unknown[]> };
}

/**
 * 读取 cordis 事件上下文（未启动返回 undefined）
 *
 * @returns 派发所需的最小上下文
 */
function readCtx(): CordisEventContext | undefined {
  return getRootCtx() as unknown as CordisEventContext | undefined;
}

/**
 * 判断某事件是否有监听器
 *
 * @param ctx cordis 上下文
 * @param name 事件名
 * @returns 是否有监听器
 */
function hasListeners(ctx: CordisEventContext, name: string): boolean {
  const hooks = ctx.events?._hooks?.[name];
  return Array.isArray(hooks) && hooks.length > 0;
}

/**
 * 记录监听器异常（保留堆栈，便于定位是哪个插件的监听器抛出）
 *
 * @param name 事件名
 * @param error 监听器抛出的异常
 */
function logListenerFailure(name: string, error: unknown): void {
  const detail =
    error instanceof Error ? error.stack ?? error.message : String(error);
  // info 日志按单行落盘：堆栈换行压成 " | "，保留插件文件/行号供定位
  aiLogger.warn(`[cordis] event "${name}" listener failed: ${detail.replace(/\r?\n/g, ' | ')}`);
}

/** 永不中止的兜底信号（DSH 契约要求 exec.signal 始终存在） */
const IDLE_SIGNAL = new AbortController().signal;

/**
 * 创建 DSH 形状的工具执行对象（`tools/*` 事件观测面）
 *
 * @param params 工具名、调用 id、入参、取消信号、线程 id
 * @returns 冻结前的执行对象
 */
function buildToolExecution(params: {
  threadId: string;
  toolName: string;
  callId?: string;
  args?: Record<string, unknown>;
  signal?: AbortSignal;
}): Record<string, unknown> {
  return {
    name: params.toolName,
    ...(params.callId ? { callId: params.callId } : {}),
    // info DSH 契约中 exec.arguments 与 exec.signal 始终存在：插件监听器普遍直接读取
    arguments: params.args ?? {},
    signal: params.signal ?? IDLE_SIGNAL,
    // info agent 一律取稳定门面：与 agent/* 事件及插件工具 exec 中的对象是同一个实例
    agent: getDshAgentFacade(params.threadId, null),
  };
}

/**
 * 判断事件当前是否应派发（运行时已启动且有监听器）
 *
 * @param name 事件名
 * @returns 是否应派发
 */
export function shouldEmitCordisEvent(name: string): boolean {
  const ctx = readCtx();
  return ctx !== undefined && hasListeners(ctx, name);
}

/**
 * 同步派发 cordis 事件（无运行时/无监听器零开销；监听器异常吞掉）
 *
 * @param name 事件名
 * @param args 事件参数
 */
export function emitCordisEvent(name: string, ...args: unknown[]): void {
  const ctx = readCtx();
  if (!ctx || !hasListeners(ctx, name)) {
    return;
  }
  try {
    ctx.emit(name, ...args);
  } catch (error) {
    logListenerFailure(name, error);
  }
}

/**
 * 并行派发 cordis 事件（等待全部监听器；异常吞掉）
 *
 * @param name 事件名
 * @param args 事件参数
 */
export async function parallelCordisEvent(name: string, ...args: unknown[]): Promise<void> {
  const ctx = readCtx();
  if (!ctx || !hasListeners(ctx, name)) {
    return;
  }
  try {
    await ctx.parallel(name, ...args);
  } catch (error) {
    logListenerFailure(name, error);
  }
}

/**
 * 串行派发 cordis 事件（无运行时/无监听器返回 undefined；监听器异常吞掉）
 *
 * @param name 事件名
 * @param args 事件参数
 * @returns 首个非空返回值；无监听或异常时 undefined
 */
export async function serialCordisEvent(name: string, ...args: unknown[]): Promise<unknown> {
  const ctx = readCtx();
  if (!ctx || !hasListeners(ctx, name)) {
    return undefined;
  }
  try {
    return await ctx.serial(name, ...args);
  } catch (error) {
    logListenerFailure(name, error);
    return undefined;
  }
}

/**
 * 瀑布派发 cordis 事件（无运行时/无监听器返回 undefined；监听器异常吞掉）
 *
 * 说明：末位参数须由调用方传入终止续延（`next`），监听器通过它取默认决策。
 *
 * @param name 事件名
 * @param args 事件参数（末位为终止续延）
 * @returns 决策值；无监听或异常时 undefined
 */
export async function waterfallCordisEvent(name: string, ...args: unknown[]): Promise<unknown> {
  const ctx = readCtx();
  if (!ctx || !hasListeners(ctx, name)) {
    return undefined;
  }
  try {
    return await ctx.waterfall(name, ...args);
  } catch (error) {
    logListenerFailure(name, error);
    return undefined;
  }
}

/** 代理生命周期阶段 */
export type CordisAgentLifecyclePhase = 'created' | 'status' | 'disposed';

/** 代理事件载荷（插件可见的最小面，agentId 为 IDE 线程 id） */
export interface CordisAgentEventPayload {
  /** 代理/线程 id */
  agentId: string;
  /** 工作区根 */
  cwd?: string;
  /** 状态取值（status 事件携带，官方口径 idle/running） */
  status?: DshAgentStatus;
  /** 代理来源（created 事件携带，缺省 startup） */
  source?: string;
}

/**
 * 派发代理生命周期事件（载荷对齐官方 DSH 形状：`{ agent }` / `{ agent, status }`）
 *
 * - `agent/created` 走 serial：同步监听器抛错/返回非空可否决发布（与官方语义一致）
 * - `agent/status`、`agent/disposed` 走 emit
 *
 * @param phase 生命周期阶段
 * @param payload 事件载荷（agentId/cwd/status/source）
 */
export function emitCordisAgentLifecycle(
  phase: CordisAgentLifecyclePhase,
  payload: CordisAgentEventPayload,
): void {
  const eventName =
    phase === 'created' ? 'agent/created' : phase === 'disposed' ? 'agent/disposed' : 'agent/status';
  if (!shouldEmitCordisEvent(eventName)) {
    return;
  }
  const ctx = readCtx();
  if (!ctx) {
    return;
  }
  // info agent 一律取稳定门面：事件载荷与 exec.agent 中的对象身份一致
  const agent = getDshAgentFacade(payload.agentId, payload.cwd ?? null);
  try {
    if (phase === 'disposed') {
      ctx.emit(eventName, { agent });
      return;
    }
    if (phase === 'created') {
      void ctx
        .serial(eventName, { agent, source: payload.source ?? 'startup' })
        .catch((error: unknown) => {
          logListenerFailure(eventName, error);
        });
      return;
    }
    const status = payload.status ?? 'idle';
    // info 门面状态与事件载荷同步，插件读 agent.status 与监听 status 事件结论一致
    setDshAgentFacadeStatus(payload.agentId, status);
    ctx.emit(eventName, { agent, status });
  } catch (error) {
    logListenerFailure(eventName, error);
  }
}

/** 代理 pre-step 决策（官方形状） */
export interface CordisAgentPreStepDecision {
  /** 决策类型：reject 跳过本步，enter 进入本步 */
  kind: 'reject' | 'enter';
  /** 本步消息（enter 时可被插件替换） */
  messages?: unknown[];
  /** 是否开启新的请求序列（可选，宿主按需消费） */
  startsRequestSeries?: boolean;
}

/**
 * 派发 `agent/pre-step`（waterfall：插件可改写本步消息或直接拒绝本步）
 *
 * @param params 线程 id、工作区根、消息、轮次、步号与取消信号
 * @returns 本步应使用的消息；插件拒绝本步时 null（调用方据此跳过）
 */
export async function emitCordisAgentPreStep(params: {
  threadId: string;
  cwd?: string;
  messages: unknown[];
  turn: number;
  step: number;
  signal: AbortSignal;
}): Promise<unknown[] | null> {
  // info 官方 pre-step 的 messages 是 UserMessage（带 source.kind）：插件普遍直接读
  // info message.source.kind；宿主消息无该字段时投影一层，派发后按需还原，绝不回写宿主消息
  const injected = new WeakSet<object>();
  const origins = new WeakMap<object, unknown>();
  const projected = params.messages.map((message) => {
    if (!message || typeof message !== 'object') {
      return message;
    }
    const record = message as Record<string, unknown>;
    if (record.source && typeof record.source === 'object') {
      return message;
    }
    const projectedMessage: Record<string, unknown> = {
      ...record,
      source: record.role === 'user' ? { kind: 'user' } : { kind: 'plugin', plugin: 'yuna-ide' },
    };
    injected.add(projectedMessage);
    origins.set(projectedMessage, message);
    return projectedMessage;
  });
  const decision = await waterfallCordisEvent(
    'agent/pre-step',
    {
      agent: getDshAgentFacade(params.threadId, params.cwd ?? null),
      messages: projected,
      turn: params.turn,
      step: params.step,
      signal: params.signal,
    },
    // info 官方默认决策：next() 即进入本步并沿用原消息
    async (): Promise<CordisAgentPreStepDecision> => ({
      kind: 'enter',
      messages: projected,
    }),
  );
  // info 无监听器（或监听器异常）时原样放行
  if (decision === undefined) {
    return params.messages;
  }
  const normalized = decision as CordisAgentPreStepDecision | null;
  if (normalized?.kind === 'reject') {
    return null;
  }
  if (normalized?.kind === 'enter' && Array.isArray(normalized.messages)) {
    // info 还原宿主消息：插件原样放回投影对象时直接交还原引用（宿主零拷贝、零字段污染）
    let changed = normalized.messages.length !== params.messages.length;
    const restored = normalized.messages.map((message, index) => {
      if (message && typeof message === 'object' && injected.has(message as object)) {
        const origin = origins.get(message as object);
        if (origin !== undefined) {
          return origin;
        }
      }
      if (message !== params.messages[index]) {
        changed = true;
      }
      return message;
    });
    return changed ? restored : params.messages;
  }
  return params.messages;
}

/**
 * 派发 `agent/request-error`（waterfall：插件可认领重试）
 *
 * @param params 线程 id、工作区根、轮次、步号、供应方、失败原因、重试策略与取消信号
 * @returns 是否有插件认领重试（`{ kind: 'retry' }`）
 */
export async function emitCordisAgentRequestError(params: {
  threadId: string;
  cwd?: string;
  turn: number;
  step: number;
  provider: string;
  failure: unknown;
  retryPolicy?: unknown;
  signal: AbortSignal;
}): Promise<boolean> {
  const decision = await waterfallCordisEvent(
    'agent/request-error',
    {
      agent: getDshAgentFacade(params.threadId, params.cwd ?? null),
      turn: params.turn,
      step: params.step,
      provider: params.provider,
      failure: params.failure,
      retryPolicy: params.retryPolicy,
      signal: params.signal,
    },
    // info 官方默认决策：不认领重试
    async (): Promise<undefined> => undefined,
  );
  return (decision as { kind?: unknown } | null | undefined)?.kind === 'retry';
}

/**
 * 派发 `agent/turn-stopping`（serial：插件可在回合收尾前落盘/收尾）
 *
 * @param params 线程 id、工作区根、轮次与取消信号
 */
export async function emitCordisAgentTurnStopping(params: {
  threadId: string;
  cwd?: string;
  turn: number;
  signal: AbortSignal;
}): Promise<void> {
  await serialCordisEvent('agent/turn-stopping', {
    agent: getDshAgentFacade(params.threadId, params.cwd ?? null),
    turn: params.turn,
    signal: params.signal,
  });
}

/**
 * 派发 `agent/error`（emit：回合内异常的可观测面）
 *
 * @param params 线程 id、工作区根、轮次、步号与错误
 */
export function emitCordisAgentError(params: {
  threadId: string;
  cwd?: string;
  turn: number;
  step: number;
  error: unknown;
}): void {
  emitCordisEvent('agent/error', {
    agent: getDshAgentFacade(params.threadId, params.cwd ?? null),
    turn: params.turn,
    step: params.step,
    error: params.error,
  });
}

/** 助手流帧类型（只投影文本增量与非文本标记） */
export type CordisAssistantStreamKind = 'text-delta' | 'end';

/**
 * 派发助手流帧事件
 *
 * 说明：DSH 语义中 `end` 帧不是回合终点，插件仅用于观测增量。
 *
 * @param params 线程 id、帧类型与文本
 */
export function emitCordisAssistantStream(params: {
  threadId: string;
  kind: CordisAssistantStreamKind;
  text?: string;
}): void {
  if (!shouldEmitCordisEvent('agent/assistant-stream')) {
    return;
  }
  emitCordisEvent('agent/assistant-stream', {
    agentId: params.threadId,
    kind: params.kind,
    ...(params.text !== undefined ? { text: params.text } : {}),
    // info end 帧显式标注非回合终点（与 DSH 语义一致）
    ...(params.kind === 'end' ? { turnEnding: false } : {}),
  });
}

/**
 * 派发工具结果事件（`tools/result` 观测语义）
 *
 * 说明：载荷按 DSH `ToolExecution` / `ToolExecutionResult` 口径补齐
 * （`arguments` 与 `signal` 始终存在），插件监听器不得因缺字段抛错。
 *
 * @param params 工具名、调用 id、入参、取消信号、是否失败、结果摘要与结果值
 */
export function emitCordisToolResult(params: {
  threadId: string;
  toolName: string;
  callId?: string;
  args?: Record<string, unknown>;
  signal?: AbortSignal;
  isError: boolean;
  summary?: string;
  value?: unknown;
}): void {
  if (!shouldEmitCordisEvent('tools/result')) {
    return;
  }
  emitCordisEvent(
    'tools/result',
    buildToolExecution({
      threadId: params.threadId,
      toolName: params.toolName,
      ...(params.callId ? { callId: params.callId } : {}),
      ...(params.args ? { args: params.args } : {}),
      ...(params.signal ? { signal: params.signal } : {}),
    }),
    {
      isError: params.isError,
      content: [
        { type: 'text', text: params.summary ?? '' },
      ],
      ...(params.summary !== undefined ? { summary: params.summary } : {}),
      // info DSH 失败结果以 error.message 承载原因（插件按此判定审批拒绝/执行期错误）
      ...(params.isError ? { error: { message: params.summary ?? '工具执行失败' } } : {}),
      ...(params.value !== undefined ? { value: params.value } : {}),
    },
  );
}

/**
 * 派发工具注册表变更事件（插件注册/卸载工具后由适配器调用）
 */
export function emitCordisToolsChange(): void {
  emitCordisEvent('tools/change');
}

/**
 * 派发命令注册表变更事件
 */
export function emitCordisCommandsChange(): void {
  emitCordisEvent('commands/change');
}

/**
 * 派发技能注册表变更事件
 */
export function emitCordisSkillsChange(): void {
  emitCordisEvent('skills/change');
}
