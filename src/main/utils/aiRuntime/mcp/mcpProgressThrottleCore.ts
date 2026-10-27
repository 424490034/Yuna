/**
 * mcpProgressThrottleCore — MCP 进度 IPC 广播节流纯核心
 *
 * 节流策略（实现取简）：
 * - 每工具调用独立窗口（默认 200ms）：首帧立即广播，窗口内帧合并为最新一帧；
 * - 末帧（progress 达到 total 或比率满格）必达，节流不吞完成状态；
 * - 仅作用于 IPC 广播，不改变调用方 onProgress 回调语义。
 */

/** 默认节流窗口毫秒 */
export const MCP_PROGRESS_THROTTLE_MS = 200;

/** 节流决策入参 */
export interface ProgressThrottleDecisionInput {
  // info 上次实际广播时间戳（null 表示本调用尚无广播，即首帧）
  lastSentAt: number | null;
  // info 当前时间戳
  now: number;
  // info 是否末帧（完成帧必达）
  final: boolean;
  // info 节流窗口毫秒
  windowMs: number;
}

/**
 * 节流决策：是否立即广播当前帧
 * 返回 false 表示窗口内合并（仅记录最新帧，等待末帧或调用结束冲刷）
 */
export function shouldBroadcastProgressFrame(input: ProgressThrottleDecisionInput): boolean {
  if (input.final) return true;
  if (input.lastSentAt === null) return true;
  return input.now - input.lastSentAt >= input.windowMs;
}

/** 末帧判定入参 */
export interface FinalProgressFrameInput {
  // info 服务端原始进度值
  progress: number;
  // info 服务端声明的总量（缺失或为 0 时比率分母退化为 1）
  total?: number;
}

/** 末帧判定：progress 达到 total（或无 total 时比率满格）视作完成帧 */
export function isFinalProgressFrame(input: FinalProgressFrameInput): boolean {
  if (input.total !== undefined && input.total > 0) {
    return input.progress >= input.total;
  }
  return input.progress >= 1;
}
