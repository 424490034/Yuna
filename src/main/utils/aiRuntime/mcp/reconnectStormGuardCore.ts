/**
 * reconnectStormGuardCore — MCP 重连风暴熔断纯核心
 * 病理场景：stdio server 完成 initialize+tools/list 握手后立即退出，
 * 每次重连都会「成功」并清零退避计数 → 无限 fork 循环。
 * 解法：滑动窗口记录失联事件，且成功重连不清零窗口计数；
 * 窗口内失联次数超限即熔断，由用户手动重连解除。
 */

/** 风暴检测滑动窗口宽度（30s 内的失联事件参与计数） */
export const RECONNECT_STORM_WINDOW_MS = 30_000;
/** 窗口内允许的最大失联次数（超过即熔断） */
export const RECONNECT_STORM_BURST_LIMIT = 5;

/** 单个 server 的风暴防护状态（时间戳数组，旧事件滚动剔除） */
export type ReconnectStormState = {
  /** 最近失联事件时间戳列表（毫秒） */
  crashTimestamps: number[];
};

/** 创建空的风暴防护状态 */
export function createReconnectStormState(): ReconnectStormState {
  return { crashTimestamps: [] };
}

/** 清空状态（用户手动重连解除熔断时调用） */
export function resetReconnectStormState(state: ReconnectStormState): void {
  state.crashTimestamps = [];
}

/** 风暴判定结果 */
export interface ReconnectStormVerdict {
  /** 是否允许本次自动重连 */
  allowed: boolean;
  /** 当前窗口内失联次数 */
  recentCount: number;
  /** 窗口宽度（日志观测用） */
  windowMs: number;
  /** 熔断阈值（日志观测用） */
  burstLimit: number;
}

/**
 * 记录一次失联并判定是否允许自动重连
 * 滚动剔除窗口外旧事件后追加本次时间戳，再按阈值判定
 * @param state server 的风暴防护状态（原地更新）
 * @param nowMs 当前时间戳（毫秒，注入以便测试）
 * @param windowMs 窗口宽度（默认 30s）
 * @param burstLimit 熔断阈值（默认 5）
 */
export function recordCrashAndCheck(
  state: ReconnectStormState,
  nowMs: number,
  windowMs = RECONNECT_STORM_WINDOW_MS,
  burstLimit = RECONNECT_STORM_BURST_LIMIT,
): ReconnectStormVerdict {
  // info 剔除滑出窗口的旧失联事件（单次瞬态失败很快老化出窗）
  state.crashTimestamps = state.crashTimestamps.filter((ts) => nowMs - ts < windowMs);
  state.crashTimestamps.push(nowMs);
  const recentCount = state.crashTimestamps.length;
  return {
    allowed: recentCount <= burstLimit,
    recentCount,
    windowMs,
    burstLimit,
  };
}

/** 是否已处于熔断状态（窗口内计数超阈值） */
export function isStormTripped(
  state: ReconnectStormState,
  nowMs: number,
  windowMs = RECONNECT_STORM_WINDOW_MS,
  burstLimit = RECONNECT_STORM_BURST_LIMIT,
): boolean {
  return state.crashTimestamps.filter((ts) => nowMs - ts < windowMs).length >= burstLimit;
}
