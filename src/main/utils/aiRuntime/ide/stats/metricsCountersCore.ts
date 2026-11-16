/**
 * metricsCountersCore — 压缩与等待的进程内指标计数器（无 IO，纯内存）。
 *
 * 口径：每次压缩评估、每次等待工具调用各登记一次，供指标核对读取；
 * 只保留累计值，不保存请求内容或任务 id。
 */

/** 计数器快照 */
export interface MetricsCountersSnapshot {
  /** 压缩评估次数 */
  compactionEvaluations: number;
  /** 压缩判定触发次数 */
  compactionTriggered: number;
  /** 等待唤醒次数 */
  waitWakes: number;
  /** 等待超时次数 */
  waitTimeouts: number;
  /** 等待累计耗时（毫秒） */
  waitElapsedMsSum: number;
}

/** 计数器状态 */
const state: MetricsCountersSnapshot = {
  compactionEvaluations: 0,
  compactionTriggered: 0,
  waitWakes: 0,
  waitTimeouts: 0,
  waitElapsedMsSum: 0,
};

/**
 * 登记一次压缩评估。
 * @param wouldTrigger 本次评估是否会触发压缩
 */
export function recordCompactionEvaluation(wouldTrigger: boolean): void {
  state.compactionEvaluations += 1;
  if (wouldTrigger) {
    state.compactionTriggered += 1;
  }
}

/**
 * 登记一次等待唤醒。
 * @param input 结局与已等待时长
 */
export function recordWaitWake(input: { outcome: string; elapsedMs: number }): void {
  state.waitWakes += 1;
  if (input.outcome === 'timeout') {
    state.waitTimeouts += 1;
  }
  if (Number.isFinite(input.elapsedMs) && input.elapsedMs > 0) {
    state.waitElapsedMsSum += input.elapsedMs;
  }
}

/** 读取计数器快照 */
export function readMetricsCounters(): MetricsCountersSnapshot {
  return { ...state };
}

/** 清空计数器（测试用） */
export function resetMetricsCounters(): void {
  state.compactionEvaluations = 0;
  state.compactionTriggered = 0;
  state.waitWakes = 0;
  state.waitTimeouts = 0;
  state.waitElapsedMsSum = 0;
}
