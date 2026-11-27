/**
 * lapsCore — 多阶段等待耗时分段记录（纯逻辑）。
 *
 * 每次 lap 把距离上一次 lap（或起点）的时间计入指定阶段；
 * record 输出各阶段毫秒数与 totalMs，供结构化日志直接落盘。
 */

/** 阶段耗时记录器 */
export class Laps {
  /** 记录起点（毫秒） */
  private readonly start: number;

  /** 上一次 lap 时刻（毫秒） */
  private last: number;

  /** 各阶段累计耗时（毫秒） */
  private readonly phases: Record<string, number> = {};

  /** 时间源（测试可注入） */
  private readonly now: () => number;

  constructor(now: () => number = () => performance.now()) {
    this.now = now;
    this.start = now();
    this.last = this.start;
  }

  /**
   * 把距离上一次分段的耗时计入指定阶段（同阶段多次调用累加）。
   * @param phase 阶段名
   */
  lap(phase: string): void {
    const current = this.now();
    this.phases[phase] = (this.phases[phase] ?? 0) + Math.round(current - this.last);
    this.last = current;
  }

  /**
   * 输出各阶段耗时与总耗时。
   * @returns 阶段毫秒表（含 totalMs）
   */
  record(): Record<string, number> {
    return {
      ...this.phases,
      totalMs: Math.round(this.now() - this.start),
    };
  }
}

/** 空停结构化日志输入 */
export interface EmptyStopLogInput {
  /** 线程 id */
  threadId: string;
  /** 请求 id（失败轮定位） */
  requestId: string;
  /** 实际服务模型 */
  modelId?: string;
  /** 实际服务 provider */
  provider?: string;
  /** provider 结束原因 */
  stopReason?: string;
  /** provider 结束明细类型 */
  stopType?: string;
  /** 分段耗时（交付链路 Laps） */
  deliveryLaps?: Record<string, number>;
}

/**
 * 生成空停结构化日志行。
 * @param input 线程、请求与分段耗时
 * @returns 单行 JSON 文本
 */
export function formatEmptyStopLog(input: EmptyStopLogInput): string {
  return JSON.stringify({
    event: 'turn.empty-stop',
    threadId: input.threadId,
    requestId: input.requestId,
    ...(input.modelId ? { modelId: input.modelId } : {}),
    ...(input.provider ? { provider: input.provider } : {}),
    ...(input.stopReason ? { stopReason: input.stopReason } : {}),
    ...(input.stopType ? { stopType: input.stopType } : {}),
    ...(input.deliveryLaps ? { deliveryLaps: input.deliveryLaps } : {}),
  });
}
