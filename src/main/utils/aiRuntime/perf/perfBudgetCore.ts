/**
 * 性能冒烟预算核心：计时、预算判定与规模退化检测
 *
 * 口径：
 * - 计时只覆盖被测任务，不含外部准备成本；
 * - 多次取样取最优，压制系统调度抖动；
 * - 规模退化按“单位成本放大倍数”判定，拦截超线性回退而非微优化波动；
 * - YUNA_SKIP_PERF_GATE=1 时显式跳过阈值断言，仅保留诊断输出。
 */

/** 性能门禁豁免环境变量名 */
export const PERF_GATE_SKIP_ENV = 'YUNA_SKIP_PERF_GATE';

/** 单次计时结果 */
export interface PerfTimedResult<T> {
  /** 被测任务返回值 */
  result: T;
  /** 耗时（毫秒） */
  durationMs: number;
}

/** 预算判定入参 */
export interface PerfBudgetInput {
  /** 场景标签 */
  label: string;
  /** 实测耗时（毫秒） */
  durationMs: number;
  /** 预算上限（毫秒） */
  budgetMs: number;
}

/** 预算判定结果 */
export interface PerfBudgetEvaluation extends PerfBudgetInput {
  /** 是否通过（显式跳过时视为通过） */
  ok: boolean;
  /** 是否显式跳过 */
  skipped: boolean;
  /** 诊断说明 */
  message: string;
}

/** 规模退化判定入参 */
export interface PerfScalingInput {
  /** 判定标签 */
  label: string;
  /** 小规模总耗时（毫秒） */
  smallDurationMs: number;
  /** 小规模单位数 */
  smallUnits: number;
  /** 大规模总耗时（毫秒） */
  largeDurationMs: number;
  /** 大规模单位数 */
  largeUnits: number;
  /** 单位成本允许放大的倍数上限 */
  maxPerUnitRatio: number;
}

/** 规模退化判定结果 */
export interface PerfScalingEvaluation {
  /** 判定标签 */
  label: string;
  /** 小规模单位成本（毫秒） */
  smallPerUnitMs: number;
  /** 大规模单位成本（毫秒） */
  largePerUnitMs: number;
  /** 是否通过（显式跳过时视为通过） */
  ok: boolean;
  /** 是否显式跳过 */
  skipped: boolean;
  /** 诊断说明 */
  message: string;
}

/** 判断是否显式跳过性能门禁 */
export function isPerfGateSkipped(): boolean {
  return process.env[PERF_GATE_SKIP_ENV] === '1';
}

/** 计一次同步任务耗时 */
export function measurePerfSync<T>(task: () => T): PerfTimedResult<T> {
  const start = process.hrtime.bigint();
  const result = task();
  return { result, durationMs: Number(process.hrtime.bigint() - start) / 1e6 };
}

/** 计一次异步任务耗时 */
export async function measurePerfAsync<T>(task: () => Promise<T>): Promise<PerfTimedResult<T>> {
  const start = process.hrtime.bigint();
  const result = await task();
  return { result, durationMs: Number(process.hrtime.bigint() - start) / 1e6 };
}

/** 同步多次取样取最优 */
export function bestPerfSync<T>(task: () => T, attempts: number): PerfTimedResult<T> {
  const times = Math.max(1, Math.floor(attempts));
  let best: PerfTimedResult<T> | undefined;
  for (let index = 0; index < times; index += 1) {
    const sample = measurePerfSync(task);
    if (!best || sample.durationMs < best.durationMs) {
      best = sample;
    }
  }
  return best as PerfTimedResult<T>;
}

/** 异步多次取样取最优 */
export async function bestPerfAsync<T>(
  task: () => Promise<T>,
  attempts: number,
): Promise<PerfTimedResult<T>> {
  const times = Math.max(1, Math.floor(attempts));
  let best: PerfTimedResult<T> | undefined;
  for (let index = 0; index < times; index += 1) {
    const sample = await measurePerfAsync(task);
    if (!best || sample.durationMs < best.durationMs) {
      best = sample;
    }
  }
  return best as PerfTimedResult<T>;
}

/**
 * 判定耗时是否在预算内
 *
 * @param input 预算判定入参
 * @returns 判定结果与诊断说明
 */
export function evaluatePerfBudget(input: PerfBudgetInput): PerfBudgetEvaluation {
  const skipped = isPerfGateSkipped();
  const withinBudget = input.durationMs <= input.budgetMs;
  const ok = skipped || withinBudget;
  const message = skipped
    ? `${input.label}：显式跳过性能门禁（实测 ${input.durationMs.toFixed(2)}ms / 预算 ${input.budgetMs}ms）`
    : `${input.label}：实测 ${input.durationMs.toFixed(2)}ms / 预算 ${input.budgetMs}ms`;
  // info 输出诊断行，便于本地与 CI 直接比对预算
  console.log(`[perf] ${message}`);
  return { ...input, ok, skipped, message };
}

/**
 * 断言预算通过；未通过时抛出可定位的诊断错误
 *
 * @param evaluation 预算判定结果
 */
export function assertPerfBudget(evaluation: PerfBudgetEvaluation): void {
  if (evaluation.ok) {
    return;
  }
  throw new Error(`[perf] 性能预算超限：${evaluation.message}`);
}

/**
 * 判定规模放大后单位成本是否退化
 *
 * @param input 规模退化判定入参
 * @returns 判定结果与诊断说明
 */
export function evaluatePerfScaling(input: PerfScalingInput): PerfScalingEvaluation {
  const skipped = isPerfGateSkipped();
  const smallPerUnitMs = input.smallUnits > 0 ? input.smallDurationMs / input.smallUnits : 0;
  const largePerUnitMs = input.largeUnits > 0 ? input.largeDurationMs / input.largeUnits : 0;
  // info 小规模单位成本加下限，避免计时精度不足把阈值压成 0
  const limitPerUnitMs = Math.max(smallPerUnitMs, 1e-6) * Math.max(1, input.maxPerUnitRatio);
  const withinScaling = largePerUnitMs <= limitPerUnitMs;
  const ok = skipped || withinScaling;
  const message = skipped
    ? `${input.label}：显式跳过规模退化门禁（单位成本 ${smallPerUnitMs.toFixed(4)}ms → ${largePerUnitMs.toFixed(4)}ms）`
    : `${input.label}：单位成本 ${smallPerUnitMs.toFixed(4)}ms → ${largePerUnitMs.toFixed(4)}ms，上限 ${Math.max(1, input.maxPerUnitRatio)}×`;
  // info 输出规模诊断行，便于识别超线性回退
  console.log(`[perf] ${message}`);
  return { label: input.label, smallPerUnitMs, largePerUnitMs, ok, skipped, message };
}

/**
 * 断言规模退化判定通过；未通过时抛出可定位的诊断错误
 *
 * @param evaluation 规模退化判定结果
 */
export function assertPerfScaling(evaluation: PerfScalingEvaluation): void {
  if (evaluation.ok) {
    return;
  }
  throw new Error(`[perf] 规模退化超限：${evaluation.message}`);
}
