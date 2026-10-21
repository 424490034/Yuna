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
