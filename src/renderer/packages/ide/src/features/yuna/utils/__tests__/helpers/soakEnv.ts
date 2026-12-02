/**
 * 渲染侧 soak 公共夹具：可配置轮次与阶段诊断。
 */

/** 读取 soak 轮次（默认短、CI 友好） */
export function readSoakRounds(fallback: number): number {
  const parsed = Number(process.env.YUNA_SOAK_ROUNDS);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.min(Math.floor(parsed), 100);
}

/** 读取 soak 等待时长（毫秒） */
export function readSoakWaitMs(fallback = 2_000): number {
  const parsed = Number(process.env.YUNA_SOAK_WAIT_TIMEOUT_MS);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.min(Math.floor(parsed), 120_000);
}

/** 渲染侧阶段诊断记录 */
export class RenderSoakStageTracker {
  /** 场景名 */
  private readonly name: string;
  /** 起始时间 */
  private readonly startedAt = Date.now();
  /** 当前阶段 */
  private current = 'init';
  /** 最近阶段轨迹 */
  private readonly trail: string[] = [];

  /**
   * @param name 场景名
   */
  constructor(name: string) {
    this.name = name;
  }

  /** 标记进入阶段 */
  mark(stage: string): void {
    this.current = stage;
    this.trail.push(`${stage}@${Date.now() - this.startedAt}ms`);
    if (this.trail.length > 24) {
      this.trail.shift();
    }
  }

  /** 生成阶段诊断文本 */
  describe(reason: unknown): string {
    const message = reason instanceof Error ? reason.message : String(reason);
    return (
      `[render-soak:${this.name}] 阶段=${this.current} 耗时=${Date.now() - this.startedAt}ms` +
      ` 原因=${message} 轨迹=${this.trail.join(' -> ')}`
    );
  }

  /** 包装异常并保留 cause */
  wrap(reason: unknown): Error {
    const wrapped = new Error(this.describe(reason));
    (wrapped as Error & { cause?: unknown }).cause = reason;
    return wrapped;
  }
}
