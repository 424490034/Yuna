/**
 * advisorEmissionGuardCore — advisor 旁注发射守卫的纯核（无 IO）。
 *
 * 单轮非 blocker 条数上限 + 滑动窗口速率上限（防旁注淹没主流程）；
 * blocker 恒定放行（不受普通上限约束）；超限丢弃并累计计数可追溯。
 */
import type { AdvisorNote } from './advisorCore';

/** 单轮非 blocker 旁注上限（blocker 豁免） */
export const ADVISOR_EMISSION_TURN_MAX = 4;

/** 速率窗口内非 blocker 旁注上限 */
export const ADVISOR_EMISSION_RATE_MAX = 8;

/** 速率窗口长度（毫秒） */
export const ADVISOR_EMISSION_RATE_WINDOW_MS = 60_000;

/** 发射判定结果 */
export interface AdvisorEmissionDecision {
  /** 放行的旁注（保持原顺序） */
  admitted: AdvisorNote[];
  /** 本轮丢弃条数（含单轮超限与速率超限） */
  droppedCount: number;
}

/** 线程发射状态 */
interface EmissionState {
  /** 窗口内已放行非 blocker 的时间戳 */
  windowMs: number[];
  /** 累计丢弃条数 */
  dropped: number;
}

/** 线程 → 发射状态表 */
const stateByThread = new Map<string, EmissionState>();

/**
 * 判定本轮旁注是否放行：blocker 恒放行；非 blocker 先过单轮上限闸再过速率窗口闸。
 * @param threadId 线程标识
 * @param notes 待发射旁注
 * @param nowMs 当前时间（缺省取真实时钟，测试可注入）
 */
export function admitAdvisorEmission(
  threadId: string,
  notes: AdvisorNote[],
  nowMs: number = Date.now(),
): AdvisorEmissionDecision {
  const state = stateByThread.get(threadId) ?? { windowMs: [], dropped: 0 };
  stateByThread.set(threadId, state);
  // 滑动窗口清理：仅保留窗口内时间戳
  state.windowMs = state.windowMs.filter((ts) => nowMs - ts < ADVISOR_EMISSION_RATE_WINDOW_MS);
  const admitted: AdvisorNote[] = [];
  let droppedCount = 0;
  let turnCount = 0;
  for (const note of notes) {
    // blocker 恒定放行，不占普通配额
    if (note.severity === 'blocker') {
      admitted.push(note);
      continue;
    }
    // 单轮上限闸
    if (turnCount >= ADVISOR_EMISSION_TURN_MAX) {
      droppedCount += 1;
      continue;
    }
    // 速率窗口闸
    if (state.windowMs.length >= ADVISOR_EMISSION_RATE_MAX) {
      droppedCount += 1;
      continue;
    }
    turnCount += 1;
    state.windowMs.push(nowMs);
    admitted.push(note);
  }
  state.dropped += droppedCount;
  return { admitted, droppedCount };
}

/** 读取线程累计丢弃条数（观测用） */
export function readAdvisorEmissionDropped(threadId: string): number {
  return stateByThread.get(threadId)?.dropped ?? 0;
}

/** 清除线程发射守卫状态（线程删除联动/测试复位） */
export function resetAdvisorEmission(threadId: string): void {
  stateByThread.delete(threadId);
}
