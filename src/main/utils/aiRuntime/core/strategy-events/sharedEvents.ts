/**
 * 策略事件契约：决策/观测两族事件与公共上下文
 *
 * 口径：
 * - 决策事件：机制层先产出默认决策（data），订阅者返回同形值即覆盖，
 *   返回 null/undefined 或事件原 data 均表示不干预；
 * - 观测事件：只读快照，fire-and-forget，订阅者返回值被忽略；
 * - 全部 payload 走 interface 强类型，总线链路禁止 any。
 */

/** 公共调用上下文（ts 由总线派发时注入，发射方只需携带业务标识） */
export interface StrategyEventContext {
  /** 会话标识 */
  sessionId?: string;
  /** 线程标识 */
  threadId?: string;
  /** 派发时间戳（epoch ms） */
  ts: number;
}

/** 决策事件：data 为机制层默认决策，订阅者可返回同形覆盖值 */
export interface StrategyDecisionEvent<TType extends string, TData> {
  /** 事件类型判别 */
  type: TType;
  /** 机制层产生的默认决策（订阅者原样返回即「不干预」） */
  data: TData;
  /** 调用上下文 */
  context: StrategyEventContext;
}

/** 观测事件：无返回值，订阅者返回值被忽略 */
export interface StrategyObserveEvent<TType extends string, TData> {
  /** 事件类型判别 */
  type: TType;
  /** 观测数据（只读快照，订阅者不得修改） */
  data: TData;
  /** 调用上下文 */
  context: StrategyEventContext;
}
