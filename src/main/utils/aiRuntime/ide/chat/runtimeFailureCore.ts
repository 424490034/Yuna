/**
 * runtimeFailureCore — 失败轮定位与模型回退原因（纯逻辑）。
 *
 * 统一产出：
 * - errorId：由错误处置标志压成稳定位图，供失败轮与渲染层定位；
 * - requestId：一次失败请求的稳定标识；
 * - fallback：model_change 的 from/trigger/reason 说明。
 */

/** 模型回退触发原因 */
export type ModelFallbackTrigger =
  | 'request-error'
  | 'agent-loop'
  | 'usage-preflight'
  | 'missing-credential';

/** model_change 的 fallback 说明 */
export interface ModelFallbackCause {
  /** 离开的模型 */
  from: string;
  /** 触发原因 */
  trigger: ModelFallbackTrigger;
  /** 失败轮错误或用量/凭据情况 */
  reason?: string;
}

/** 错误处置标志（与流错误分类同口径的最小子集） */
export interface RuntimeErrorFlags {
  /** 额度上限 */
  usageLimit?: boolean;
  /** 鉴权失败 */
  authError?: boolean;
  /** 限流 */
  rateLimited?: boolean;
  /** 参数校验失败 */
  validation?: boolean;
  /** 上下文超限 */
  contextOverflow?: boolean;
  /** 主动中止 */
  aborted?: boolean;
}

/** errorId 位定义 */
const ERROR_ID_BITS: Readonly<Record<string, number>> = {
  usageLimit: 1 << 0,
  authError: 1 << 1,
  rateLimited: 1 << 2,
  validation: 1 << 3,
  contextOverflow: 1 << 4,
  aborted: 1 << 5,
};

/**
 * 把处置标志压成稳定位图。
 * @param flags 处置标志
 * @returns errorId（无标志为 0）
 */
export function createRuntimeErrorId(flags?: RuntimeErrorFlags): number {
  if (!flags) {
    return 0;
  }
  let id = 0;
  const record = flags as unknown as Record<string, boolean | undefined>;
  for (const [flag, bit] of Object.entries(ERROR_ID_BITS)) {
    if (record[flag] === true) {
      id |= bit;
    }
  }
  return id;
}

/** 自增请求序号（进程内单调） */
let requestSequence = 0;

/**
 * 生成一次失败请求的稳定标识。
 * @param threadId 线程 id
 * @param streamNonce 同一流批次序号（可选）
 * @returns requestId
 */
export function createRuntimeRequestId(
  threadId: string,
  streamNonce?: number,
): string {
  requestSequence += 1;
  const nonce = streamNonce === undefined ? '0' : streamNonce.toString(36);
  return `req_${threadId}_${nonce}_${requestSequence.toString(36)}`;
}

/** 回退原因判定输入 */
export interface FallbackTriggerInput {
  /** 是否 agent 循环主动停轮（非请求失败） */
  agentLoop?: boolean;
  /** 是否用量预检提前改写请求 */
  usagePreflight?: boolean;
  /** 是否缺少可用凭据 */
  missingCredential?: boolean;
  /** 错误处置标志 */
  flags?: RuntimeErrorFlags;
}

/**
 * 推导 model_change 的 trigger。
 * @param input 停轮与失败上下文
 * @returns 触发原因（默认请求错误）
 */
export function deriveModelFallbackTrigger(
  input: FallbackTriggerInput,
): ModelFallbackTrigger {
  if (input.missingCredential === true || input.flags?.authError === true) {
    return 'missing-credential';
  }
  if (input.usagePreflight === true || input.flags?.usageLimit === true) {
    return 'usage-preflight';
  }
  if (input.agentLoop === true) {
    return 'agent-loop';
  }
  return 'request-error';
}

/**
 * 构造 model_change 的 fallback 字段。
 * @param input from/trigger/reason
 * @returns fallback 说明（reason 为空时省略）
 */
export function buildModelFallbackCause(input: {
  from: string;
  trigger: ModelFallbackTrigger;
  reason?: string;
}): ModelFallbackCause {
  const reason = input.reason?.trim();
  return {
    from: input.from,
    trigger: input.trigger,
    ...(reason ? { reason } : {}),
  };
}
