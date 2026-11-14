/**
 * 能力可用性四态内核
 *
 * 口径：
 * - 四态：可用 / 不可用 / 未探测 / 探测失败；
 * - 显式禁用优先于任何探测结果；
 * - 未探测与探测失败都不得当作可用，也不得对外误报为禁用；
 * - 消费者按四态选择「使用能力 / 跳过 / 触发探测 / 保守回退」。
 */

/** 能力可用性四态 */
export const CAPABILITY_AVAILABILITY_STATES = [
  'available',
  'unavailable',
  'unprobed',
  'probe_failed',
] as const;

/** 能力可用性状态 */
export type CapabilityAvailabilityState = (typeof CAPABILITY_AVAILABILITY_STATES)[number];

/** 能力探测结果 */
export interface CapabilityProbeResult {
  /** 探测流程是否成功完成 */
  ok: boolean;
  /** 探测得到的可用性；仅 ok 为 true 时有意义 */
  available?: boolean;
  /** 不可用或探测失败的原因 */
  reason?: string;
  /** 探测时间戳（毫秒） */
  checkedAt?: number;
}

/** 能力可用性判定输入 */
export interface CapabilityAvailabilityInput {
  /** 显式开关；false 直接判定为不可用 */
  enabled?: boolean;
  /** 最近一次探测结果；null 或省略表示尚未探测 */
  probe?: CapabilityProbeResult | null;
}

/**
 * 判定能力可用性四态
 *
 * 顺序：显式禁用 > 未探测 > 探测失败 > 探测结论。
 * 探测成功但没有给出可用结论时按探测失败处理，避免把未知状态当成可用。
 */
export function resolveCapabilityAvailability(
  input: CapabilityAvailabilityInput,
): CapabilityAvailabilityState {
  if (input.enabled === false) {
    return 'unavailable';
  }
  if (input.probe == null) {
    return 'unprobed';
  }
  if (!input.probe.ok) {
    return 'probe_failed';
  }
  if (input.probe.available === true) {
    return 'available';
  }
  if (input.probe.available === false) {
    return 'unavailable';
  }
  return 'probe_failed';
}

/** 消费者回退动作 */
export type CapabilityConsumerAction = 'use' | 'skip' | 'probe' | 'degrade';

/** 消费者实际使用的后端 */
export type CapabilityConsumerBackend = 'capability' | 'fallback';

/** 探测策略：不探测 / 惰性探测 / 允许重试 */
export type CapabilityProbePolicy = 'none' | 'lazy' | 'retry';

/** 能力消费者执行计划 */
export interface CapabilityConsumerPlan {
  /** 当前四态 */
  state: CapabilityAvailabilityState;
  /** 能力本体是否可用 */
  usable: boolean;
  /** 回退动作 */
  action: CapabilityConsumerAction;
  /** 实际执行后端 */
  backend: CapabilityConsumerBackend;
  /** 探测策略 */
  probePolicy: CapabilityProbePolicy;
  /** 是否允许展示为禁用 */
  reportDisabled: boolean;
  /** 是否应展示为未知（待探测或探测失败） */
  reportUnknown: boolean;
}

/**
 * 生成能力消费者执行计划
 *
 * 只有 available 允许使用能力本体；unavailable 可展示为禁用；
 * unprobed 与 probe_failed 均走保守回退，且不得展示为禁用。
 */
export function planCapabilityConsumption(
  state: CapabilityAvailabilityState,
): CapabilityConsumerPlan {
  switch (state) {
    case 'available':
      return {
        state,
        usable: true,
        action: 'use',
        backend: 'capability',
        probePolicy: 'none',
        reportDisabled: false,
        reportUnknown: false,
      };
    case 'unavailable':
      return {
        state,
        usable: false,
        action: 'skip',
        backend: 'fallback',
        probePolicy: 'none',
        reportDisabled: true,
        reportUnknown: false,
      };
    case 'unprobed':
      return {
        state,
        usable: false,
        action: 'probe',
        backend: 'fallback',
        probePolicy: 'lazy',
        reportDisabled: false,
        reportUnknown: true,
      };
    case 'probe_failed':
      return {
        state,
        usable: false,
        action: 'degrade',
        backend: 'fallback',
        probePolicy: 'retry',
        reportDisabled: false,
        reportUnknown: true,
      };
  }
}

/** 消费者回退执行选项 */
export interface CapabilityFallbackChoices<T> {
  /** 使用能力本体 */
  useCapability: () => T;
  /** 使用保守回退路径 */
  useFallback: () => T;
  /** 触发一次探测（可选；缺省直接回退） */
  probe?: () => T;
}

/**
 * 按四态执行消费者策略
 *
 * available 走本体；unavailable 与 probe_failed 走回退；unprobed 优先探测。
 */
export function runCapabilityWithFallback<T>(
  state: CapabilityAvailabilityState,
  choices: CapabilityFallbackChoices<T>,
): T {
  switch (state) {
    case 'available':
      return choices.useCapability();
    case 'unavailable':
    case 'probe_failed':
      return choices.useFallback();
    case 'unprobed':
      return choices.probe ? choices.probe() : choices.useFallback();
  }
}
