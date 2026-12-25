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
import { appendDshHostAssistantSettlement } from './services/dshSessionEventAuthority';
import type { DshSessionEventDraft } from '../../../../../../shared/ide/dshSessionEventLog';
import type { DshSessionEvent } from '../../../../../../shared/ide/dshSessionEventTypes';
import { getRootCtx } from './cordisRuntime';
import {
  CordisAssistantStreamFrames,
  type CordisAssistantStreamOutcome,
} from './cordisAssistantStreamFrames';
import {
  appendDshSessionLogEvent,
  configureDshSessionEventBroadcaster,
  getDshAgentEventCarrier,
  getDshSessionEventCarrier,
  hasAgentScopedListeners,
  isDshAgentFacadeRealScoped,
  readAgentScopedListeners,
  recordDshSessionEvent,
  getDshAgentFacade,
  setDshAgentFacadeStatus,
  supportsDshCarrierDispatch,
  tryAnnounceDshAgentCreated,
  type DshAgentFacade,
  type DshAgentStatus,
  type DshSessionLogEvent,
  type DshSessionRecordedEvent,
} from './services/dshSessionCompat';

/** cordis 事件派发的最小结构契约 */
interface CordisEventContext {
  /** 同步派发（emit） */
  emit: (...args: unknown[]) => void;
  /** 异步并行派发（parallel） */
  parallel: (...args: unknown[]) => Promise<void>;
  /** 串行派发（serial，首个非空返回即停） */
  serial: (...args: unknown[]) => Promise<unknown>;
  /** 瀑布派发（waterfall，末位参数为终止续延） */
  waterfall: (...args: unknown[]) => Promise<unknown>;
  /** 事件钩子表（判断是否有人监听） */
  events?: { _hooks?: Record<string, unknown[]>; dispatch?: unknown };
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
 * rc.1 cordis 语义：listener 抛错不再短路后续监听，全部执行后聚合抛
 * AggregateError——宿主「吞掉 + 记录」面不变；此处展开聚合错误逐条落日志，
 * 保留各失败监听器的独立堆栈（单错误时形态与旧版一致）。
 *
 * @param name 事件名
 * @param error 监听器抛出的异常
 */
function logListenerFailure(name: string, error: unknown): void {
  // info rc.1 AggregateError 聚合：逐条展开（errors 子项各自带堆栈）
  if (error instanceof AggregateError && Array.isArray(error.errors) && error.errors.length > 0) {
    for (const item of error.errors) {
      const detail = item instanceof Error ? item.stack ?? item.message : String(item);
      aiLogger.warn(
        `[cordis] event "${name}" listener failed (aggregated): ${detail.replace(/\r?\n/g, ' | ')}`,
      );
    }
    return;
  }
  const detail = error instanceof Error ? error.stack ?? error.message : String(error);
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
 * 构造 DSH 形状的会话门面（`session/*` 事件观测面）
 *
 * 官方 Session 对象带 `id` 与 `header`；插件普遍读 session.id 做去重/路由。
 * 复用代理门面的 session 兼容面（含 requestHeader/flush/readonlyView 等垫片，
 * 与 agent.session 严格同一对象，dsh-cua 以 `agent.session !== session` 过滤自身会话）。
 *
 * @param threadId 会话线程 id
 * @param cwd 工作区根
 * @returns 会话门面（与代理门面共享同一 session 对象）
 */
function buildSessionFacade(threadId: string, cwd?: string): Record<string, unknown> {
  const facade = getDshAgentFacade(threadId, cwd ?? null);
  // info 官方 session 事件首参是 Session 本体（不是 agent 门面）
  return facade.session as unknown as Record<string, unknown>;
}

/**
 * 解析 agent 作用域事件载体（真实 scoped 上下文下按官方 carrier 路由）
 *
 * @param ctx cordis 事件上下文
 * @param facade 载荷携带的代理门面
 * @returns 事件载体；mock 上下文或未升级真实 scope 时 undefined
 */
function resolveAgentCarrier(
  ctx: CordisEventContext,
  facade: DshAgentFacade | undefined,
): unknown | undefined {
  if (!facade || !isDshAgentFacadeRealScoped(facade) || !supportsDshCarrierDispatch(ctx)) {
    return undefined;
  }
  return getDshAgentEventCarrier(facade);
}

/**
 * 解析会话作用域事件载体（真实 scoped 上下文下按官方 session carrier 路由）
 *
 * @param ctx cordis 事件上下文
 * @param facade 代理门面
 * @returns 事件载体；mock 上下文或未升级真实 scope 时 undefined
 */
function resolveSessionCarrier(
  ctx: CordisEventContext,
  facade: DshAgentFacade,
): unknown | undefined {
  if (!isDshAgentFacadeRealScoped(facade) || !supportsDshCarrierDispatch(ctx)) {
    return undefined;
  }
  return getDshSessionEventCarrier(facade);
}

/**
 * 以 carrier 或普通首参调用 cordis 事件方法
 *
 * @param ctx cordis 事件上下文
 * @param method 事件方法名
 * @param carrier 事件载体（可选）
 * @param name 事件名
 * @param args 事件参数
 * @returns 方法返回值
 */
function callCordisEventMethod(
  ctx: CordisEventContext,
  method: 'emit' | 'parallel' | 'serial' | 'waterfall',
  carrier: unknown,
  name: string,
  args: unknown[],
): unknown {
  const fn = ctx[method] as (...invokeArgs: unknown[]) => unknown;
  if (carrier !== undefined) {
    return fn.call(ctx, carrier, name, ...args);
  }
  return fn.call(ctx, name, ...args);
}

/**
 * 按官方 session carrier 语义派发会话事件（根监听与 scoped 过滤一致）
 *
 * @param name 事件名（session/event、session/created、session/disposed）
 * @param facade 代理门面
 * @param args 事件参数
 */
function emitSessionScopedEvent(name: string, facade: DshAgentFacade, args: unknown[]): void {
  const ctx = readCtx();
  if (!ctx || !hasListeners(ctx, name)) {
    return;
  }
  const carrier = resolveSessionCarrier(ctx, facade);
  try {
    callCordisEventMethod(ctx, 'emit', carrier, name, args);
  } catch (error) {
    logListenerFailure(name, error);
  }
}

// info 插件直接调用 session.append 时经此广播器同步派发 session/event
configureDshSessionEventBroadcaster((session, event: DshSessionRecordedEvent) => {
  emitCordisEvent('session/event', session, event);
});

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
 * 从事件载荷中提取 agent 门面（第一个参数携带 agent：`{ agent, ... }`）
 *
 * 官方契约：`agent/*` 事件载荷经 `agentEvents.fused` 注入 `agent`；
 * `tools/*` 事件 exec 即首参（`tools/result` 派发 `[exec, result]`）且
 * exec 契约要求 `exec.agent` 存在——两类事件统一从首参提取。
 *
 * @param args 事件参数
 * @returns 匹配的门面；载荷不带 agent 时 undefined
 */
function readPayloadFacade(args: unknown[]): DshAgentFacade | undefined {
  const first = args[0] as { agent?: unknown } | undefined;
  if (!first || typeof first !== 'object') {
    return undefined;
  }
  const agent = first.agent;
  return agent && typeof agent === 'object' && typeof (agent as { id?: unknown }).id === 'string'
    ? (agent as DshAgentFacade)
    : undefined;
}

/**
 * 转发事件给 agent 作用域监听器（官方 `Scoped<Agent>` 派发语义）
 *
 * 匹配规则：载荷携带的门面与监听器登记的门面同一实例才投递；
 * 监听器异常吞掉并记录（与根级监听器一致），绝不影响其他监听器与宿主流程。
 * 支持 async 监听器：返回 promise 挂 no-op catch（与官方 parallel 语义等价的容错面）。
 *
 * @param name 事件名
 * @param args 事件参数
 */
function dispatchToAgentScopedListeners(name: string, args: unknown[]): void {
  if (!hasAgentScopedListeners(name)) {
    return;
  }
  const facade = readPayloadFacade(args);
  // info session/* 事件首参为门面 session 对象：按 agent 门面持有的 session 身份匹配
  const sessionArg = facade ? undefined : args[0];
  if (!facade && (!sessionArg || typeof sessionArg !== 'object')) {
    return;
  }
  for (const entry of readAgentScopedListeners(name)) {
    const matched = facade
      ? entry.facade === facade
      : entry.facade.session === (sessionArg as unknown);
    if (!matched) {
      continue;
    }
    try {
      const returned = entry.listener(...args);
      if (returned && typeof (returned as Promise<unknown>).then === 'function') {
        // info async 监听器异常不冒泡：挂 no-op catch 防未处理 rejection
        (returned as Promise<unknown>).catch((error: unknown) => {
          logListenerFailure(name, error);
        });
      }
    } catch (error) {
      logListenerFailure(name, error);
    }
  }
}

/**
 * 同步派发 cordis 事件（无运行时/无监听器零开销；监听器异常吞掉）
 *
 * 说明：根级监听器经 ctx.emit 派发；agent 作用域监听器（插件经 `agent.ctx.on`
 * 注册）按官方 Scoped 语义按门面过滤后转发。
 *
 * @param name 事件名
 * @param args 事件参数
 */
export function emitCordisEvent(name: string, ...args: unknown[]): void {
  const ctx = readCtx();
  if (ctx && hasListeners(ctx, name)) {
    const facade = readPayloadFacade(args);
    const carrier = resolveAgentCarrier(ctx, facade);
    try {
      callCordisEventMethod(ctx, 'emit', carrier, name, args);
    } catch (error) {
      logListenerFailure(name, error);
    }
  }
  // info agent/* 载荷第一位携带 agent；tools/* 事件 exec 即首参（官方 [exec, result]）
  dispatchToAgentScopedListeners(name, args);
}

/**
 * 并行派发 cordis 事件（等待全部监听器；异常吞掉）
 *
 * @param name 事件名
 * @param args 事件参数
 */
export async function parallelCordisEvent(name: string, ...args: unknown[]): Promise<void> {
  const ctx = readCtx();
  if (ctx && hasListeners(ctx, name)) {
    const facade = readPayloadFacade(args);
    const carrier = resolveAgentCarrier(ctx, facade);
    try {
      await callCordisEventMethod(ctx, 'parallel', carrier, name, args);
    } catch (error) {
      logListenerFailure(name, error);
    }
  }
  dispatchToAgentScopedListeners(name, args);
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
  let result: unknown;
  if (ctx && hasListeners(ctx, name)) {
    const facade = readPayloadFacade(args);
    const carrier = resolveAgentCarrier(ctx, facade);
    try {
      result = await callCordisEventMethod(ctx, 'serial', carrier, name, args);
    } catch (error) {
      logListenerFailure(name, error);
      return undefined;
    }
  }
  dispatchToAgentScopedListeners(name, args);
  return result;
}

/**
 * 瀑布派发 cordis 事件（无运行时/无监听器返回 undefined；监听器异常吞掉）
 *
 * 说明：末位参数须由调用方传入终止续延（`next`），监听器通过它取默认决策。
 * agent 作用域监听器以「包裹根级监听器」的顺序参与瀑布：外层为 agent-scoped
 * （与官方 prepend 语义一致，监听器可短路或改写后再进根级链）。
 *
 * @param name 事件名
 * @param args 事件参数（末位为终止续延）
 * @returns 决策值；无监听或异常时 undefined
 */
export async function waterfallCordisEvent(name: string, ...args: unknown[]): Promise<unknown> {
  const facade = readPayloadFacade(args);
  const ctx = readCtx();
  const carrier = ctx ? resolveAgentCarrier(ctx, facade) : undefined;
  const scopedListeners = facade
    ? [...readAgentScopedListeners(name)].filter((entry) => entry.facade === facade)
    : [];
  const hasRoot = Boolean(ctx && hasListeners(ctx, name));
  if (!hasRoot && scopedListeners.length === 0) {
    return undefined;
  }
  // info 真实 scoped 上下文且兼容监听器已迁移：直接按 carrier 走官方瀑布链
  if (carrier !== undefined && scopedListeners.length === 0 && ctx) {
    try {
      return await callCordisEventMethod(ctx, 'waterfall', carrier, name, args);
    } catch (error) {
      logListenerFailure(name, error);
      return undefined;
    }
  }
  // info 组装派发链：最内层为根 ctx waterfall（或直接调用终止续延）
  const terminalNext = args[args.length - 1] as (() => unknown) | undefined;
  const rootNext = hasRoot && ctx
    ? (): unknown => {
        try {
          return callCordisEventMethod(ctx, 'waterfall', carrier, name, args);
        } catch (error) {
          logListenerFailure(name, error);
          return undefined;
        }
      }
    : (terminalNext as (() => unknown) | undefined);
  if (!rootNext) {
    return undefined;
  }
  // info agent-scoped 外层包裹：从最外监听器向内，每层收到 (...args, next)
  const chain = scopedListeners.reduceRight<(...extraArgs: unknown[]) => unknown>(
    (inner, entry) =>
      (...extraArgs: unknown[]) => {
        try {
          const returned = entry.listener(...extraArgs, inner);
          if (returned && typeof (returned as Promise<unknown>).then === 'function') {
            return (returned as Promise<unknown>).catch((error: unknown) => {
              logListenerFailure(name, error);
              return inner(...extraArgs);
            });
          }
          return returned;
        } catch (error) {
          // info 监听器缺陷不阻断瀑布：跳过该层继续内层
          logListenerFailure(name, error);
          return inner(...extraArgs);
        }
      },
    rootNext,
  );
  try {
    // info 去掉末位 next（由链路接管），从最外层发起
    const dispatchArgs = args.slice(0, -1);
    return await chain(...dispatchArgs);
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
 * 派发代理生命周期事件（载荷为官方 DSH 形状：`{ agent }` / `{ agent, status }`）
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
  // info 会话销毁同步清理助手流帧状态，后续同 id 重建按新生命周期重置 revision
  if (phase === 'disposed') {
    assistantStreamFrames.dispose(payload.agentId);
  }
  // info 根级无监听但 agent 作用域有监听时仍需派发（scoped 监听器独立可达）
  if (!shouldEmitCordisEvent(eventName) && !hasAgentScopedListeners(eventName)) {
    return;
  }
  // info agent 一律取稳定门面：事件载荷与 exec.agent 中的对象身份一致
  const agent = getDshAgentFacade(payload.agentId, payload.cwd ?? null);
  if (phase === 'disposed') {
    emitCordisEvent(eventName, { agent });
    return;
  }
  if (phase === 'created') {
    const source = payload.source ?? 'startup';
    // info 真实 AgentRegistry 存在时交由官方 announce 派发（经 carrier serial，避免重复公告）
    if (tryAnnounceDshAgentCreated(payload.agentId, source, payload.cwd ?? null)) {
      return;
    }
    // info created 走 serial：同步监听器失败可否决发布（官方语义）
    const ctx = readCtx();
    const payloadArg = { agent, source };
    if (ctx) {
      void ctx
        .serial(eventName, payloadArg)
        .catch((error: unknown) => {
          logListenerFailure(eventName, error);
        })
        .finally(() => {
          // info serial 只走根级链：agent-scoped 监听器按 emit 语义补发
          dispatchToAgentScopedListeners(eventName, [payloadArg]);
        });
      return;
    }
    dispatchToAgentScopedListeners(eventName, [payloadArg]);
    return;
  }
  const status = payload.status ?? 'idle';
  // info 门面状态与事件载荷同步，插件读 agent.status 与监听 status 事件结论一致
  setDshAgentFacadeStatus(payload.agentId, status);
  emitCordisEvent(eventName, { agent, status });
}

/** 官方 pre-step 的模型选择载荷（ModelSelection：provider/model 必填，推理强度可选） */
export interface CordisAgentModelSelection {
  /** 路由 provider 标识 */
  provider: string;
  /** 模型标识 */
  model: string;
  /** 推理强度（缺省沿用适配器默认） */
  reasoningEffort?: string;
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
  modelSelection: CordisAgentModelSelection;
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
      modelSelection: params.modelSelection,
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

/** 新版 `agent/request-finish` 的决策结果 */
export interface CordisAgentRequestFinishDecision {
  /** 认领重试 */
  kind: 'retry';
  /** 重发前要执行的会话变更（如压缩） */
  beforeResend?: () => void | Promise<void>;
}

/** 新版 `agent/request-finish` 的派发参数 */
export interface CordisAgentRequestFinishParams {
  /** 线程 id */
  threadId: string;
  /** 工作区根 */
  cwd?: string;
  /** 轮次 */
  turn: number;
  /** 步号 */
  step: number;
  /** 模型尝试 id */
  attemptId: string;
  /** 供应方标识 */
  provider: string;
  /** 模型标识 */
  model: string;
  /** 结束原因（官方 FinishReason 形状） */
  reason: Record<string, unknown> & { kind: string };
  /** 用量（可得时提供） */
  usage?: Record<string, unknown>;
  /** 请求开始时间（毫秒） */
  startTime: number;
  /** 请求结束时间（毫秒） */
  endTime: number;
  /** 重试策略（宿主未解析时缺省） */
  retryPolicy?: unknown;
  /** 取消信号 */
  signal: AbortSignal;
}

/**
 * 派发 `agent/request-finish`（waterfall：每次模型请求结束后的后续决策）
 *
 * @param params 尝试身份、配置、结束原因、时间与取消信号
 * @returns 插件认领重试时返回其决策，否则 undefined
 */
export async function emitCordisAgentRequestFinish(
  params: CordisAgentRequestFinishParams,
): Promise<CordisAgentRequestFinishDecision | undefined> {
  // info 官方载荷：agent 由作用域载体注入，config 为 provider/model 加可选控制项
  const payload: Record<string, unknown> = {
    agent: getDshAgentFacade(params.threadId, params.cwd ?? null),
    turn: params.turn,
    step: params.step,
    attemptId: params.attemptId,
    config: { provider: params.provider, model: params.model },
    reason: params.reason,
    ...(params.usage !== undefined ? { usage: params.usage } : {}),
    startTime: params.startTime,
    endTime: params.endTime,
    retryPolicy: params.retryPolicy,
    signal: params.signal,
  };
  const decision = await waterfallCordisEvent(
    'agent/request-finish',
    payload,
    // info 官方默认决策：不认领重试，交由宿主按既有失败链处理
    async (): Promise<undefined> => undefined,
  );
  if (
    decision !== null &&
    typeof decision === 'object' &&
    (decision as { kind?: unknown }).kind === 'retry'
  ) {
    return decision as CordisAgentRequestFinishDecision;
  }
  return undefined;
}

/**
 * 派发旧版 `agent/request-error`（waterfall：旧插件可认领重试）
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

/** 官方 `agent/assistant-stream` 的进程内帧；与 durable stream 使用同一已接受块。 */
export type CordisAgentAssistantStreamFrame =
  | {
      readonly type: 'start';
      readonly attemptId: string;
      readonly revision: number;
      readonly turn: number;
      readonly step: number;
    }
  | {
      readonly type: 'chunk';
      readonly attemptId: string;
      readonly revision: number;
      readonly index: number;
      readonly time: number;
      readonly chunk: unknown;
    }
  | {
      readonly type: 'end';
      readonly attemptId: string;
      readonly revision: number;
      readonly index: number;
      readonly outcome:
        | { readonly kind: 'committed'; readonly eventType: 'assistant/message' | 'assistant/attempt'; readonly seq: number }
        | { readonly kind: 'abandoned' };
    };

/** 向 agent 作用域派发官方助手流帧。 */
export function emitCordisAgentAssistantStream(params: {
  threadId: string;
  cwd?: string;
  frame: CordisAgentAssistantStreamFrame;
}): void {
  if (!shouldEmitCordisEvent('agent/assistant-stream') && !hasAgentScopedListeners('agent/assistant-stream')) {
    return;
  }
  emitCordisEvent('agent/assistant-stream', {
    agent: getDshAgentFacade(params.threadId, params.cwd ?? null),
    frame: params.frame,
  });
}

/** 助手流帧类型（只投影文本增量与非文本标记） */
export type CordisAssistantStreamKind = 'text-delta' | 'end';

/** 助手流密集帧状态机（按线程维护 revision/attemptId/index） */
const assistantStreamFrames = new CordisAssistantStreamFrames();

/**
 * 派发助手流帧事件
 *
 * 官方契约：载荷为 `{ agent, frame }` 密集帧（start/chunk/end），
 * end 帧不是回合终点；调用方需在步骤收口/异常路径派发 end 帧闭合尝试。
 *
 * @param params 线程 id、帧类型、文本与生命周期元数据
 */
export function emitCordisAssistantStream(params: {
  threadId: string;
  kind: CordisAssistantStreamKind;
  text?: string;
  cwd?: string;
  /** 当前轮次号（start 帧携带，缺省 0） */
  turn?: number;
  /** 当前步号（start 帧携带，缺省 0） */
  step?: number;
  /** 文本块索引（chunk 帧携带，缺省 0） */
  blockIndex?: number;
  /** 结束结果（end 帧携带，缺省 abandoned） */
  outcome?: CordisAssistantStreamOutcome;
}): void {
  if (!shouldEmitCordisEvent('agent/assistant-stream') && !hasAgentScopedListeners('agent/assistant-stream')) {
    return;
  }
  const frames =
    params.kind === 'end'
      ? assistantStreamFrames.endAttempt(params.threadId, params.outcome ?? { kind: 'abandoned' })
      : assistantStreamFrames.pushTextDelta({
          threadId: params.threadId,
          text: params.text ?? '',
          turn: params.turn ?? 0,
          step: params.step ?? 0,
          ...(params.blockIndex !== undefined ? { blockIndex: params.blockIndex } : {}),
        });
  if (frames.length === 0) {
    return;
  }
  // info 官方 fused 语义：每个帧载荷注入同一代理门面，scoped 监听器与根监听器一致可达
  const agent = getDshAgentFacade(params.threadId, params.cwd ?? null);
  for (const frame of frames) {
    emitCordisEvent('agent/assistant-stream', { agent, frame });
  }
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
  if (!shouldEmitCordisEvent('tools/result') && !hasAgentScopedListeners('tools/result')) {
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

/**
 * 派发会话日志追加事件（官方 `session/event`：`[session, event]`，emit）
 *
 * 官方语义：dsh-session 每次 append 日志事件（消息/请求头/工具记录等）时以
 * 会话对象为首参广播；插件（billion-context/cost-meter/mnemon 等）据此做
 * 持久化订阅与成本追踪。宿主在 IDE 会话事件出口处投影派发。
 *
 * @param params 会话门面与日志事件载荷
 */
export function emitCordisSessionEvent(params: {
  threadId: string;
  cwd?: string;
  event: {
    type?: unknown;
    /** 兼容旧调用方传入的 seq；实际序号由门面日志连续分配 */
    seq?: unknown;
    data?: unknown;
    surfaceOp?: unknown;
    sourceEventSeqs?: unknown;
  };
}): void {
  // info 官方日志连续性契约：序号由会话日志统一分配（seq = log.length），
  //      事件带 time 并深冻结；随后以 [session, event] 广播给监听器/投影注册表
  const { session, event } = recordDshSessionEvent({
    threadId: params.threadId,
    cwd: params.cwd,
    event: params.event,
  });
  emitCordisEvent('session/event', session, event);
}

/**
 * 提交助手持久结算，并使用同一已提交事件通知会话作用域插件。
 * 该出口不重复追加日志；实时尝试由宿主原子替换为这里返回的持久事件。
 */
export function emitCordisSessionSettlement(params: {
  threadId: string;
  cwd?: string;
  attemptId: string;
  draft: DshSessionEventDraft;
}): DshSessionEvent {
  const facade = getDshAgentFacade(params.threadId, params.cwd ?? null);
  const committed = appendDshHostAssistantSettlement(
    params.threadId,
    params.attemptId,
    params.draft,
  );
  emitSessionScopedEvent('session/event', facade, [
    buildSessionFacade(params.threadId, params.cwd),
    committed,
  ]);
  return committed;
}

/**
 * 追加会话日志事件并派发 `session/event`（供宿主轮次/步骤边界事件使用）
 *
 * @param params 会话线程 id、工作区根、事件类型、事件数据与可选显式序号
 * @returns 已写入的冻结日志事件
 */
export function emitCordisSessionLogEvent(params: {
  threadId: string;
  cwd?: string;
  type: string;
  data?: unknown;
  seq?: unknown;
}): DshSessionLogEvent {
  const facade = getDshAgentFacade(params.threadId, params.cwd ?? null);
  const committed = appendDshSessionLogEvent(facade, params.type, params.data, {
    ...(params.seq !== undefined ? { seq: params.seq } : {}),
    dispatch: false,
  });
  emitSessionScopedEvent('session/event', facade, [
    buildSessionFacade(params.threadId, params.cwd),
    committed,
  ]);
  return committed;
}

/**
 * 派发 `turn/start` 会话事件（官方 `{ turn }`，turn 从 1 起递增）
 *
 * @param params 会话线程 id、工作区根与轮次
 */
export function emitCordisSessionTurnStart(params: {
  threadId: string;
  cwd?: string;
  turn: number;
}): void {
  emitCordisSessionLogEvent({
    threadId: params.threadId,
    ...(params.cwd ? { cwd: params.cwd } : {}),
    type: 'turn/start',
    data: { turn: params.turn },
  });
}

/**
 * 派发 `turn/end` 会话事件（官方 `{ turn, reason }`）
 *
 * @param params 会话线程 id、工作区根、轮次与结束原因
 */
export function emitCordisSessionTurnEnd(params: {
  threadId: string;
  cwd?: string;
  turn: number;
  reason: Record<string, unknown> & { kind: string };
}): void {
  emitCordisSessionLogEvent({
    threadId: params.threadId,
    ...(params.cwd ? { cwd: params.cwd } : {}),
    type: 'turn/end',
    data: { turn: params.turn, reason: params.reason },
  });
}

/**
 * 派发 `step/start` 会话事件（官方 `{ turn, step }`，step 从 1 起递增）
 *
 * @param params 会话线程 id、工作区根、轮次与步号
 */
export function emitCordisSessionStepStart(params: {
  threadId: string;
  cwd?: string;
  turn: number;
  step: number;
}): void {
  emitCordisSessionLogEvent({
    threadId: params.threadId,
    ...(params.cwd ? { cwd: params.cwd } : {}),
    type: 'step/start',
    data: { turn: params.turn, step: params.step },
  });
}

/**
 * 派发 `step/end` 会话事件（官方 `{ turn, step }`）
 *
 * @param params 会话线程 id、工作区根、轮次与步号
 */
export function emitCordisSessionStepEnd(params: {
  threadId: string;
  cwd?: string;
  turn: number;
  step: number;
}): void {
  emitCordisSessionLogEvent({
    threadId: params.threadId,
    ...(params.cwd ? { cwd: params.cwd } : {}),
    type: 'step/end',
    data: { turn: params.turn, step: params.step },
  });
}

/**
 * 派发会话创建事件（官方 `session/created`：`[session]`，emit）
 *
 * @param params 会话线程 id 与工作区根
 */
export function emitCordisSessionCreated(params: { threadId: string; cwd?: string }): void {
  const facade = getDshAgentFacade(params.threadId, params.cwd ?? null);
  emitSessionScopedEvent('session/created', facade, [buildSessionFacade(params.threadId, params.cwd)]);
}

/**
 * 派发会话销毁事件（官方 `session/disposed`：`[session]`，emit）
 *
 * @param params 会话线程 id 与工作区根
 */
export function emitCordisSessionDisposed(params: { threadId: string; cwd?: string }): void {
  const facade = getDshAgentFacade(params.threadId, params.cwd ?? null);
  emitSessionScopedEvent('session/disposed', facade, [buildSessionFacade(params.threadId, params.cwd)]);
}

/**
 * 派发 settings 文档变更事件（官方 `settings/document-updated`：`(namespace, revision)`，emit）
 *
 * @param namespace settings 命名空间 id
 * @param revision 文档修订号（宿主按更新时间戳派生）
 */
export function emitCordisSettingsDocumentUpdated(namespace: string, revision: number): void {
  emitCordisEvent('settings/document-updated', namespace, revision);
}

/**
 * 派发代理收件箱插入事件（官方 `agent/inbox/inserted`：`{ message }`，emit）
 *
 * @param params 线程 id、cwd 与消息载荷
 */
export function emitCordisAgentInboxInserted(params: {
  threadId: string;
  cwd?: string;
  message: Record<string, unknown>;
}): void {
  // info 官方 UserMessage 契约：content 为内容块数组、source.kind 必有（插件直接读 source.kind）
  const raw = params.message;
  const message: Record<string, unknown> = { ...raw };
  if (typeof message.content === 'string') {
    message.content = [{ type: 'text', text: message.content }];
  }
  if (!Array.isArray(message.content)) {
    message.content = [];
  }
  if (!message.source || typeof message.source !== 'object') {
    message.source = { kind: 'user' };
  }
  emitCordisEvent('agent/inbox/inserted', {
    agent: getDshAgentFacade(params.threadId, params.cwd ?? null),
    message,
  });
}

/**
 * 派发 subagent 供应方注册变更事件（官方 `subagent/provider-added|removed`，emit）
 *
 * 说明：官方 subagents 服务挂载 provider 时已自带派发（dsh-subagent registerProvider），
 * 本函数仅供宿主自研子代理面手动广播，载荷为官方 `[provider]` 形状。
 *
 * @param provider 供应方对象（官方载荷为 provider 本体，带 name）
 * @param added true 注册 / false 移除
 */
export function emitCordisSubagentProviderChanged(
  provider: Record<string, unknown>,
  added: boolean,
): void {
  emitCordisEvent(added ? 'subagent/provider-added' : 'subagent/provider-removed', provider);
}

/**
 * 派发 LLM 适配器/模型拓扑变更事件（官方 payload-free，emit）
 *
 * 说明：官方在适配器注册/移除后广播；宿主在模型服务配置变更后派发，
 * 供 cost-meter/vision-router 等插件失效缓存。
 */
export function emitCordisLlmAdaptersUpdated(): void {
  emitCordisEvent('llm/adapters-updated');
  emitCordisEvent('llm/models-updated');
}

/**
 * 派发 `agent/request` 瀑布（官方：每步请求配置提出后插件可改写 provider/model/effort 等）
 *
 * 官方约束：插件不得改 provider/model/reasoningEffort（准备阶段已固定，改了会抛错），
 * 宿主同口径：监听器改写只允许合并进 controls（maxTokens 等），provider/model 白名单剔除。
 *
 * @param params 线程 id、cwd、轮次、步号、取消信号与种子配置
 * @returns 归一后的请求配置（provider/model/effort 保持宿主解析值）
 */
export async function emitCordisAgentRequest(params: {
  threadId: string;
  cwd?: string;
  turn: number;
  step: number;
  signal: AbortSignal;
  seed: Record<string, unknown>;
}): Promise<Record<string, unknown>> {
  // info provider/model/reasoningEffort 官方固定字段：插件改写无效（防止与 step 准备阶段不一致）
  const FIXED_KEYS = new Set(['provider', 'model', 'reasoningEffort']);
  const seed = { ...params.seed };
  const decision = (await waterfallCordisEvent(
    'agent/request',
    {
      agent: getDshAgentFacade(params.threadId, params.cwd ?? null),
      turn: params.turn,
      step: params.step,
      signal: params.signal,
    },
    async (): Promise<Record<string, unknown>> => seed,
  )) as Record<string, unknown> | null | undefined;
  if (!decision || typeof decision !== 'object') {
    return seed;
  }
  const merged: Record<string, unknown> = { ...seed };
  for (const [key, value] of Object.entries(decision)) {
    if (!FIXED_KEYS.has(key)) {
      merged[key] = value;
    }
  }
  return merged;
}

/**
 * 包装模型流（官方 `llm/stream` waterfall：插件可观测/包装 token 流）
 *
 * 宿主语义：把 IDE 主对话流（AI SDK StreamTextResult.fullStream）作为
 * 默认流交给瀑布链；插件监听器收到 `(..., options, next)`，返回替代流
 * （AsyncIterable）或原样 `await next()`。任一监听器异常回落默认流。
 *
 * @param params 线程 id、cwd、取消信号与默认流工厂
 * @returns 经插件链包装后的流（无监听时即默认流）
 */
export async function wrapCordisLlmStream<T>(params: {
  threadId: string;
  cwd?: string;
  signal: AbortSignal;
  defaultStream: () => AsyncIterable<T>;
}): Promise<AsyncIterable<T>> {
  const decision = await waterfallCordisEvent(
    'llm/stream',
    {
      agent: getDshAgentFacade(params.threadId, params.cwd ?? null),
      signal: params.signal,
    },
    // info 官方 llm/stream 契约为同步瀑布：最内层 next() 必须直接返回 AsyncIterable。
    //      cost-meter 等包装器会在拿到下游后立即取 Symbol.asyncIterator；若终止回调为
    //      async，插件会拿到 Promise 并按非迭代流失败。
    (): AsyncIterable<T> => params.defaultStream(),
  );
  if (decision && typeof (decision as AsyncIterable<T>)[Symbol.asyncIterator] === 'function') {
    return decision as AsyncIterable<T>;
  }
  return params.defaultStream();
}
