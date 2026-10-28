/**
 * 策略事件总线：机制层与策略层解耦的类型化订阅/派发设施
 *
 * 语义：
 * - dispatchDecision 竞速：订阅者按 priority 从高到低串行执行（避免并发写同一
 *   决策，后序订阅者收到前序覆盖后的最新决策），单个订阅者 await 上限 timeoutMs
 *   （默认 2000ms）；超时/抛错/返回 null|undefined/非法形状一律视为「不干预」，
 *   继续后续订阅者；全部不干预时返回机制层默认决策（原引用）；
 * - emitObserve fire-and-forget：不返回 Promise、不 await、吞错，不阻塞发射方；
 * - 无订阅者快路径：一次 Map 查找即返回，零额外开销；
 * - 订阅者覆盖默认决策时打一条 INFO 审计日志（策略覆盖：<type> via <source>）；
 *   订阅者异常降级走 DEBUG 级，不污染常规日志。
 */
import { aiLogger } from '../../../logger';
import type {
  StrategyDecisionEvent,
  StrategyEventContext,
  StrategyObserveEvent,
} from './sharedEvents';
import {
  DEFAULT_DECISION_TIMEOUT_MS,
  type DecisionSubscription,
  describeErrorForLog,
  insertByPriority,
  invokeDecisionHandler,
  isValidDecisionPayload,
  logDecisionOverride,
  type ObserveSubscription,
} from './strategyBusInternals';

/** 订阅选项 */
export interface StrategySubscribeOptions {
  /** 订阅者标识（审计日志定位来源） */
  source: string;
  /** 优先级，越大越先执行；缺省 0 */
  priority?: number;
}

/** 决策订阅表：事件类型 → 按 priority 降序的订阅者列表 */
const decisionSubs = new Map<string, DecisionSubscription[]>();

/** 观测订阅表：事件类型 → 按 priority 降序的订阅者列表 */
const observeSubs = new Map<string, ObserveSubscription[]>();

/**
 * 订阅决策事件：handler 返回同形覆盖值即生效；返回 null/undefined 或事件原
 * data 表示不干预。返回的函数用于取消订阅。
 */
export function subscribeDecision<T extends StrategyDecisionEvent<string, unknown>>(
  type: T['type'],
  handler: (event: T) => Promise<T['data'] | null | undefined> | T['data'] | null | undefined,
  options: StrategySubscribeOptions,
): () => void {
  const subscription: DecisionSubscription = {
    source: options.source,
    priority: options.priority ?? 0,
    handler: handler as unknown as DecisionSubscription['handler'],
  };
  insertByPriority(decisionSubs, type, subscription);
  // 返回取消订阅函数：按订阅者标识与处理函数引用移除
  return () => {
    const list = decisionSubs.get(type);
    if (!list) {
      return;
    }
    const index = list.findIndex(
      (item) => item.handler === subscription.handler && item.source === subscription.source,
    );
    if (index >= 0) {
      list.splice(index, 1);
    }
    if (list.length === 0) {
      decisionSubs.delete(type);
    }
  };
}

/** 订阅观测事件：返回值被忽略，同步抛错/异步拒绝均被总线吞掉；返回取消订阅函数 */
export function subscribeObserve<T extends StrategyObserveEvent<string, unknown>>(
  type: T['type'],
  handler: (event: T) => Promise<void> | void,
  options: StrategySubscribeOptions,
): () => void {
  const subscription: ObserveSubscription = {
    source: options.source,
    priority: options.priority ?? 0,
    handler: handler as unknown as ObserveSubscription['handler'],
  };
  insertByPriority(observeSubs, type, subscription);
  // 返回取消订阅函数：按订阅者标识与处理函数引用移除
  return () => {
    const list = observeSubs.get(type);
    if (!list) {
      return;
    }
    const index = list.findIndex(
      (item) => item.handler === subscription.handler && item.source === subscription.source,
    );
    if (index >= 0) {
      list.splice(index, 1);
    }
    if (list.length === 0) {
      observeSubs.delete(type);
    }
  };
}

/**
 * 派发决策事件（竞速语义）
 * - 无订阅者：立即返回 data（零开销快路径）
 * - 订阅者按 priority 从高到低串行执行，单个 await 上限 timeoutMs（默认 2000ms）
 * - 超时/抛错/返回 null|undefined/非法形状 → 视为不干预，继续后续订阅者
 * - 后序订阅者收到前序覆盖后的最新决策（链式传递）
 * - 返回事件原 data（同一引用）视为不干预，不打覆盖日志
 */
export async function dispatchDecision<T>(
  type: string,
  data: T,
  context: Omit<StrategyEventContext, 'ts'>,
  options?: { timeoutMs?: number },
): Promise<T> {
  // 快路径：无订阅者时零开销返回默认决策
  const subs = decisionSubs.get(type);
  if (!subs || subs.length === 0) {
    return data;
  }
  const timeoutMs = options?.timeoutMs ?? DEFAULT_DECISION_TIMEOUT_MS;
  // 派发上下文：注入时间戳，本轮全部订阅者共享同一份
  const eventContext: StrategyEventContext = { ...context, ts: Date.now() };
  // 快照订阅者：派发期间的订阅变更不影响本轮
  const snapshot = [...subs];
  // 当前决策值：随覆盖链式向后传递
  let current: unknown = data;
  for (const sub of snapshot) {
    const event: StrategyDecisionEvent<string, unknown> = {
      type,
      data: current,
      context: eventContext,
    };
    const returned = await invokeDecisionHandler(sub, event, timeoutMs);
    // 超时/抛错（返回 undefined）或显式 null：视为不干预
    if (returned === undefined || returned === null) {
      continue;
    }
    // 非法形状（标量/数组）：视为不干预并降级记录
    if (!isValidDecisionPayload(returned)) {
      aiLogger.debug(`[aiRuntime] 策略覆盖值形状非法已降级: type=${type}, source=${sub.source}`);
      continue;
    }
    // 原样返回事件 data：不干预，不打覆盖日志
    if (returned === current) {
      continue;
    }
    // 覆盖生效：INFO 审计 + 链式更新当前决策
    logDecisionOverride(type, sub.source, current, returned);
    current = returned;
  }
  return current as T;
}

/**
 * 派发观测事件（fire-and-forget）
 * 不返回 Promise、不 await；订阅者同步抛错/异步拒绝均被吞掉，不影响发射方
 */
export function emitObserve(
  type: string,
  data: unknown,
  context: Omit<StrategyEventContext, 'ts'>,
): void {
  // 快路径：无订阅者时零开销返回
  const subs = observeSubs.get(type);
  if (!subs || subs.length === 0) {
    return;
  }
  const event: StrategyObserveEvent<string, unknown> = {
    type,
    data,
    context: { ...context, ts: Date.now() },
  };
  // 快照订阅者：触发期间的订阅变更不影响本轮
  for (const sub of [...subs]) {
    try {
      const returned = sub.handler(event);
      // 异步订阅者：拒绝吞掉并 DEBUG 记录，避免未处理 rejection
      if (returned instanceof Promise) {
        returned.catch((error: unknown) => {
          aiLogger.debug(
            `[aiRuntime] 观测订阅者异步异常已吞掉: type=${type}, source=${sub.source}, error=${describeErrorForLog(error)}`,
          );
        });
      }
    } catch (error) {
      // 同步抛错吞掉：观测链路不允许影响主流程
      aiLogger.debug(
        `[aiRuntime] 观测订阅者异常已吞掉: type=${type}, source=${sub.source}, error=${describeErrorForLog(error)}`,
      );
    }
  }
}

/** 仅测试用：清空全部订阅（生产代码严禁调用） */
export function resetStrategyBusForTest(): void {
  decisionSubs.clear();
  observeSubs.clear();
}
