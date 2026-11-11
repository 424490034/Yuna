/**
 * 子任务隔离选择核心（纯函数，无 IO）
 *
 * 职责：把按任务传入的 `isolated` 归一为「跟随全局 / 强制隔离 / 强制不隔离」，
 * 并在隔离能力关闭时给出可读拒绝。未设置 `isolated` 时完全沿用全局策略，
 * 保证既有调用行为不漂移。
 */

/** 隔离能力关闭时收到 isolated=true 的拒绝文案 */
const ISOLATION_CAPABILITY_DISABLED_MESSAGE =
  '当前未启用子任务隔离能力，请省略 isolated 字段或改为 false 使用常规执行。';

/** 非布尔隔离值的拒绝文案 */
const ISOLATION_INVALID_TYPE_MESSAGE =
  'isolated 只接受布尔值；省略该字段可按全局隔离策略执行。';

/** 按任务隔离选择归一结果 */
export type TaskIsolationSelection =
  | { kind: 'inherit' }
  | { kind: 'enabled' }
  | { kind: 'disabled' }
  | { kind: 'invalid'; message: string };

/** 按任务隔离判定结果 */
export interface TaskIsolationDecision {
  /** 是否可受理 */
  ok: boolean;
  /** 本次任务是否走隔离执行 */
  isolate: boolean;
  /** 是否由任务显式选择（true/false）；false 表示跟随全局 */
  explicit: boolean;
  /** 拒绝原因（ok=false 时提供） */
  message?: string;
}

/**
 * 归一按任务隔离值。
 *
 * undefined、null 表示未设置，跟随全局策略；布尔值原样映射；
 * 其余类型视为非法，交由派发前拒绝。
 *
 * @param value 工具入参中的原始 isolated 值
 * @returns 归一后的选择结果
 */
export function normalizeTaskIsolationSelection(value: unknown): TaskIsolationSelection {
  if (value === undefined || value === null) {
    return { kind: 'inherit' };
  }
  if (typeof value === 'boolean') {
    return value ? { kind: 'enabled' } : { kind: 'disabled' };
  }
  return { kind: 'invalid', message: ISOLATION_INVALID_TYPE_MESSAGE };
}

/**
 * 判定按任务隔离请求。
 *
 * 未设置时沿用全局能力（能力开启即隔离，关闭即不隔离）；
 * 显式 true 在能力关闭时拒绝；显式 false 始终允许，用于在全局开启时按任务退出隔离。
 *
 * @param params 原始值与隔离能力开关
 * @returns 判定结果（携带本次是否隔离与是否为显式选择）
 */
export function judgeTaskIsolationRequest(params: {
  value: unknown;
  capabilityEnabled: boolean;
}): TaskIsolationDecision {
  const selection = normalizeTaskIsolationSelection(params.value);
  if (selection.kind === 'invalid') {
    return {
      ok: false,
      isolate: false,
      explicit: true,
      message: selection.message,
    };
  }
  if (selection.kind === 'enabled') {
    if (!params.capabilityEnabled) {
      return {
        ok: false,
        isolate: false,
        explicit: true,
        message: ISOLATION_CAPABILITY_DISABLED_MESSAGE,
      };
    }
    return { ok: true, isolate: true, explicit: true };
  }
  if (selection.kind === 'disabled') {
    // info 显式退出隔离：即使全局开启也按任务不隔离
    return { ok: true, isolate: false, explicit: true };
  }
  // info 未设置：与既有全局策略完全一致
  return { ok: true, isolate: params.capabilityEnabled, explicit: false };
}

/**
 * 解析批量派发时单个子任务的有效隔离值。
 *
 * 子任务项显式给出布尔值时以项为准，否则继承调用级默认值；
 * 两侧都未设置时返回 undefined，保持跟随全局策略。
 *
 * @param params 子任务项隔离值与调用级默认隔离值
 * @returns 传给单个子任务的原始隔离值
 */
export function resolveTaskBatchIsolationValue(params: {
  itemValue: unknown;
  rootValue: unknown;
}): unknown {
  const item = normalizeTaskIsolationSelection(params.itemValue);
  if (item.kind !== 'inherit') {
    return params.itemValue;
  }
  const root = normalizeTaskIsolationSelection(params.rootValue);
  return root.kind === 'inherit' ? undefined : params.rootValue;
}
