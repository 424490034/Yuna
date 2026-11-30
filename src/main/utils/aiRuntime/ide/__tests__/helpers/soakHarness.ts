/**
 * Soak 公共夹具：可配置轮次/等待时长、阶段诊断、计时器泄漏探针与有界内存趋势。
 *
 * 轮次与时长默认短，CI 环境可通过 YUNA_SOAK_ROUNDS / YUNA_SOAK_WAIT_TIMEOUT_MS 放大；
 * 内存趋势默认只做结构有界断言，YUNA_SOAK_HEAP_ASSERT=1 时才追加堆增长上限断言。
 */

import { getHeapStatistics } from 'node:v8';

export { createTimerLeakProbe } from './timerProbe';
export type { TimerLeakProbe } from './timerProbe';

/** Soak 运行参数 */
export interface SoakLimits {
  /** 轮次 */
  rounds: number;
  /** 单次等待上限（毫秒） */
  waitTimeoutMs: number;
  /** 是否启用堆增长断言 */
  assertHeap: boolean;
  /** 每轮允许的堆增长上限（字节） */
  heapBytesPerRound: number;
}

/** 读取正整数环境变量并限制范围 */
function readPositiveInt(name: string, fallback: number, max: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) {
    return fallback;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.min(Math.floor(parsed), max);
}

/**
 * 解析 soak 参数。
 * @param fallbackRounds 缺省轮次
 * @param fallbackWaitMs 缺省等待时长（毫秒）
 * @returns 规范化后的运行参数
 */
export function readSoakLimits(fallbackRounds: number, fallbackWaitMs = 8_000): SoakLimits {
  const heapMb = readPositiveInt('YUNA_SOAK_HEAP_PER_ROUND_MB', 4, 256);
  return {
    rounds: readPositiveInt('YUNA_SOAK_ROUNDS', fallbackRounds, 100),
    waitTimeoutMs: readPositiveInt('YUNA_SOAK_WAIT_TIMEOUT_MS', fallbackWaitMs, 120_000),
    assertHeap: process.env.YUNA_SOAK_HEAP_ASSERT === '1',
    heapBytesPerRound: heapMb * 1024 * 1024,
  };
}

/** 阶段诊断记录：失败时输出阶段名、耗时与轨迹 */
export class SoakStageTracker {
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
      `[soak:${this.name}] 阶段=${this.current} 耗时=${Date.now() - this.startedAt}ms` +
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

/**
 * 在指定阶段执行任务，失败时补充阶段诊断。
 * @param tracker 阶段记录器
 * @param stage 阶段名
 * @param task 任务
 * @returns 任务结果
 */
export async function runSoakStage<T>(
  tracker: SoakStageTracker,
  stage: string,
  task: () => Promise<T>,
): Promise<T> {
  tracker.mark(stage);
  try {
    return await task();
  } catch (error) {
    throw tracker.wrap(error);
  }
}

/** 堆趋势采样器 */
export interface HeapTrendSampler {
  /** 记录一次采样 */
  sample(): void;
  /** 计算每轮增长字节数 */
  growthPerRoundBytes(rounds: number): number;
  /** 当前采样字节数 */
  currentBytes(): number;
}

/** 创建堆趋势采样器 */
export function createHeapTrendSampler(): HeapTrendSampler {
  const baseline = getHeapStatistics().used_heap_size;
  let current = baseline;
  return {
    sample: () => {
      current = getHeapStatistics().used_heap_size;
    },
    growthPerRoundBytes: (rounds) => Math.max(0, (current - baseline) / Math.max(1, rounds)),
    currentBytes: () => current,
  };
}

/**
 * 仅在显式开启时断言堆增长有界，避免 GC 抖动卡默认门禁。
 * @param limits 运行参数
 * @param tracker 阶段记录器
 * @param sampler 堆采样器
 */
export function assertBoundedHeapTrend(
  limits: SoakLimits,
  tracker: SoakStageTracker,
  sampler: HeapTrendSampler,
): void {
  if (!limits.assertHeap) {
    return;
  }
  const perRound = sampler.growthPerRoundBytes(limits.rounds);
  if (perRound > limits.heapBytesPerRound) {
    tracker.mark('assert-heap');
    throw tracker.wrap(
      new Error(
        `堆增长超界：每轮 ${(perRound / 1024 / 1024).toFixed(2)}MB` +
          ` > 上限 ${(limits.heapBytesPerRound / 1024 / 1024).toFixed(2)}MB`,
      ),
    );
  }
}

/**
 * 轮询等待条件成立。
 * @param check 条件
 * @param timeoutMs 超时上限
 */
export async function waitForCondition(check: () => boolean, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) {
      return;
    }
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 15);
    });
  }
  throw new Error(`等待条件超时：${timeoutMs}ms`);
}
