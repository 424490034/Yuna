/**
 * midTurnDeadEndCore — 轮内裁剪死路处置纯核心（洋葱圈 Core 层）
 *
 * 职责：判定轮内裁剪（prepareStep 的轻量预算裁剪）出现「候选耗尽仍超限」
 * 时的处置方式——先尝试一次强制降级（放开热前缀改写限制）；降级仍不达标时
 * 进入「死路停驻」：本轮继续使用已裁剪消息推进（不携带未经裁剪的超限内容），
 * 同时抑制后续 step 的重复救援与重复告警，并把死路状态带出以阻断自动续跑。
 * 连续无进展时反复重发超限上下文只会徒增 token 并诱发模型空转。
 */

/**
 * 处置结论：
 * - use-trimmed=采用轮内裁剪结果（未死路）；
 * - use-forced=采用强制降级结果；
 * - dead-end-parked=死路停驻（沿用已裁剪内容、抑制重复救援/告警、由轮末阻断续跑）。
 */
export type MidTurnDeadEndAction = 'use-trimmed' | 'use-forced' | 'dead-end-parked';

/** 轮内压缩死路错误码：prepareStep 抛出后由流错误分支识别，停止发送超限请求 */
export const MID_TURN_DEAD_END_CODE = 'MID_TURN_DEAD_END';

/** 轮内压缩死路错误：不再把未裁剪视图发往 provider，直接中止本轮 */
export class MidTurnDeadEndError extends Error {
  /** 固定错误码，供流式错误分支识别 */
  readonly code = MID_TURN_DEAD_END_CODE;

  constructor(message = `${MID_TURN_DEAD_END_CODE}: 轮内压缩未能腾出空间`) {
    super(message);
    this.name = 'MidTurnDeadEndError';
  }
}

/** 判定任意错误是否为轮内压缩死路错误 */
export function isMidTurnDeadEndError(error: unknown): boolean {
  return (
    error instanceof MidTurnDeadEndError ||
    (typeof error === 'object' &&
      error !== null &&
      (error as { code?: unknown }).code === MID_TURN_DEAD_END_CODE)
  );
}

/** 判定流错误事件是否由轮内压缩死路触发（兼容 SDK 包装错误码/消息） */
export function isMidTurnDeadEndStreamError(input: {
  code?: string;
  message?: string;
  error?: unknown;
}): boolean {
  return (
    isMidTurnDeadEndError(input.error) ||
    input.code === MID_TURN_DEAD_END_CODE ||
    String(input.message ?? '').includes(MID_TURN_DEAD_END_CODE)
  );
}

/** 处置判定入参 */
export interface MidTurnDeadEndInput {
  /** 轮内裁剪是否死路（候选耗尽仍超限） */
  deadEnd: boolean;
  /** 强制降级结果是否可用（有裁剪结果） */
  forcedAvailable: boolean;
  /** 强制降级结果是否仍死路 */
  forcedDeadEnd: boolean;
}

/**
 * 死路处置判定：
 * 未死路 → 采用轮内裁剪结果；
 * 死路且强制降级成功 → 采用强制降级结果；
 * 其余（死路且降级失败/不可用）→ 死路停驻（不中止本轮，由轮末统一阻断续跑）。
 */
export function resolveMidTurnDeadEndAction(input: MidTurnDeadEndInput): MidTurnDeadEndAction {
  if (!input.deadEnd) {
    return 'use-trimmed';
  }
  if (input.forcedAvailable && !input.forcedDeadEnd) {
    return 'use-forced';
  }
  return 'dead-end-parked';
}
