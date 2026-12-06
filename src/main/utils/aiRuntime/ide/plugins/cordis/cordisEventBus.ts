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

/** cordis 事件派发的最小结构契约 */
interface CordisEventContext {
  /** 同步派发（emit） */
  emit: (name: string, ...args: unknown[]) => void;
  /** 异步并行派发（parallel） */
  parallel: (name: string, ...args: unknown[]) => Promise<void>;
  /** 串行派发（serial，首个非空返回即停） */
  serial: (name: string, ...args: unknown[]) => Promise<unknown>;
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
    aiLogger.warn(
      `[cordis] event "${name}" listener failed: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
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
    aiLogger.warn(
      `[cordis] event "${name}" listener failed: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}

/** 代理生命周期阶段 */
export type CordisAgentLifecyclePhase = 'created' | 'status' | 'disposed';

/** 代理事件载荷（插件可见的最小面） */
export interface CordisAgentEventPayload {
  /** 代理/线程 id */
  agentId: string;
  /** 工作区根 */
  cwd?: string;
  /** 状态描述（status 事件携带） */
  status?: string;
}

/**
 * 派发代理生命周期事件
 *
 * @param phase 生命周期阶段
 * @param payload 事件载荷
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
  try {
    // info created/status 走 serial 语义（首个非空返回可拦截），disposed 走 emit
    if (phase === 'disposed') {
      ctx.emit(eventName, payload);
    } else {
      void ctx.serial(eventName, payload).catch(() => undefined);
    }
  } catch (error) {
    aiLogger.warn(
      `[cordis] event "${eventName}" listener failed: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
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
 * @param params 工具名、调用 id、是否失败、结果摘要
 */
export function emitCordisToolResult(params: {
  threadId: string;
  toolName: string;
  callId?: string;
  isError: boolean;
  summary?: string;
}): void {
  if (!shouldEmitCordisEvent('tools/result')) {
    return;
  }
  emitCordisEvent(
    'tools/result',
    {
      name: params.toolName,
      ...(params.callId ? { callId: params.callId } : {}),
      agent: { id: params.threadId },
    },
    {
      isError: params.isError,
      ...(params.summary !== undefined ? { summary: params.summary } : {}),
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
