/**
 * 策略事件总线内部工具：订阅表操作、竞速调用、形状校验与日志
 * 仅由 strategyEventBus 使用，不对外暴露。
 */
import { aiLogger } from '../../../logger';
import type {
  StrategyDecisionEvent,
  StrategyObserveEvent,
} from './sharedEvents';

/** 决策派发默认超时上限（毫秒） */
export const DEFAULT_DECISION_TIMEOUT_MS = 2000;

/** 决策订阅者（总线内部形态，payload 已受控擦除为 unknown） */
export interface DecisionSubscription {
  /** 订阅者标识 */
  source: string;
  /** 优先级（越大越先执行） */
  priority: number;
  /** 处理函数：返回覆盖决策；返回 null/undefined 或事件原 data 均表示不干预 */
  handler: (event: StrategyDecisionEvent<string, unknown>) => Promise<unknown> | unknown;
}

/** 观测订阅者（总线内部形态） */
export interface ObserveSubscription {
  /** 订阅者标识 */
  source: string;
  /** 优先级（越大越先执行） */
  priority: number;
  /** 处理函数：返回值被忽略 */
  handler: (event: StrategyObserveEvent<string, unknown>) => Promise<void> | void;
}

/** 按 priority 降序插入订阅者（同优先级保持订阅先后，顺序稳定） */
export function insertByPriority<T extends { priority: number }>(
  map: Map<string, T[]>,
  type: string,
  item: T,
): void {
  const list = map.get(type);
  if (!list) {
    map.set(type, [item]);
    return;
  }
  let index = list.length;
  for (let i = 0; i < list.length; i += 1) {
    if (item.priority > list[i].priority) {
      index = i;
      break;
    }
  }
  list.splice(index, 0, item);
}

/**
 * 调用单个决策订阅者并与超时竞速
 * 超时/抛错统一返回 undefined（视为不干预），不向派发方传播
 */
export async function invokeDecisionHandler(
  sub: DecisionSubscription,
  event: StrategyDecisionEvent<string, unknown>,
  timeoutMs: number,
): Promise<unknown> {
  // 超时计时器：竞速结束后在 finally 统一清理
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeoutPromise = new Promise<undefined>((resolve) => {
      timer = setTimeout(resolve, timeoutMs, undefined);
    });
    const handlerPromise = Promise.resolve().then(() => sub.handler(event));
    // 超时胜出后迟到的失败不能再冒泡：提前挂兜底 catch 吞掉
    handlerPromise.catch(() => undefined);
    // await 统一消化同步/异步返回值
    return await Promise.race([handlerPromise, timeoutPromise]);
  } catch (error) {
    // 订阅者抛错降级：DEBUG 记录后视为不干预，不影响主流程
    aiLogger.debug(
      `[aiRuntime] 策略订阅者异常已降级: type=${event.type}, source=${sub.source}, error=${describeErrorForLog(error)}`,
    );
    return undefined;
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

/** 决策覆盖值形状校验：必须为普通对象（null 已在上游按不干预处理，数组/标量视为非法） */
export function isValidDecisionPayload(value: unknown): boolean {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 覆盖审计日志：策略覆盖：<type> via <source>：默认 → 覆盖值 */
export function logDecisionOverride(
  type: string,
  source: string,
  before: unknown,
  after: unknown,
): void {
  aiLogger.info(
    `[aiRuntime] 策略覆盖：${type} via ${source}：${stringifyForLog(before)} → ${stringifyForLog(after)}`,
  );
}

/** 决策值日志序列化（循环引用等异常场景降级为占位符） */
function stringifyForLog(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return '[unserializable]';
  }
}

/** 错误对象日志摘要（保留 message，非 Error 走字符串化） */
export function describeErrorForLog(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
