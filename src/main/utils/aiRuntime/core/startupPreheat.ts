/**
 * 启动分片预热协调器
 *
 * 口径：
 * - 预热任务按顺序执行，任务体通过 slicer 在分片间让出主线程；
 * - 总预算耗尽后停止预热（剩余任务标记超时），保证预热有界、不阻塞主流程；
 * - 单个任务失败只记录并继续后续任务，失败不向上抛、不影响启动；
 * - 同一预热器重复 start 幂等：进行中复用同一个 Promise，完成后复用同一结果。
 */

import {
  runWorkSlice,
  WORK_SLICE_MS,
  yieldToEventLoop,
  type SlicedWork,
} from './slicedWork';

/** 预热总预算（毫秒）：超过后停止剩余预热，避免拖慢启动 */
export const DEFAULT_PREHEAT_BUDGET_MS = 1_500;

/** 预热任务状态 */
export type PreheatJobStatus = 'completed' | 'failed' | 'timeout';

/** 单个预热任务的结论 */
export interface PreheatJobResult {
  /** 任务标识 */
  id: string;
  /** 任务状态 */
  status: PreheatJobStatus;
  /** 失败原因（仅 failed 时存在） */
  error?: string;
}

/** 预热整体结论 */
export interface PreheatSummary {
  /** 各任务结论（按执行顺序） */
  results: PreheatJobResult[];
  /** 是否有任务因总预算耗尽而未完成 */
  budgetExhausted: boolean;
}

/** 预热让出控制器：任务体通过它感知分片与预算 */
export interface PreheatSlicer {
  /**
   * 当前分片用满时间或预算耗尽时让出/停止
   *
   * @returns 可继续返回 true；预算耗尽返回 false
   */
  yieldIfDue(): Promise<boolean>;
  /**
   * 以时间分片驱动同步生成器；预算耗尽时丢弃剩余工作
   *
   * @param work 分片工作体
   */
  runGenerator(work: SlicedWork): Promise<void>;
}

/** 单个预热任务 */
export interface PreheatJob {
  /** 任务标识（日志与结论定位） */
  id: string;
  /**
   * 执行预热体
   *
   * @param slicer 让出控制器
   */
  run: (slicer: PreheatSlicer) => Promise<unknown> | unknown;
}

/** 预热运行选项 */
export interface PreheatOptions {
  /** 预热任务列表 */
  jobs: readonly PreheatJob[];
  /** 总预算（毫秒），缺省 DEFAULT_PREHEAT_BUDGET_MS */
  budgetMs?: number;
  /** 单分片时间上限（毫秒），缺省 WORK_SLICE_MS */
  sliceMs?: number;
  /** 单调时钟注入（测试用） */
  now?: () => number;
  /** 宏任务让出注入（测试用） */
  yieldMacrotask?: () => Promise<void>;
  /** 单任务失败回调（缺省静默） */
  onError?: (jobId: string, error: unknown) => void;
}

/** 构造一个让出控制器与预算判定器 */
function createSlicer(options: {
  budgetMs: number;
  sliceMs: number;
  now: () => number;
  yieldMacrotask: () => Promise<void>;
}): { slicer: PreheatSlicer; isBudgetExhausted: () => boolean } {
  const startedAt = options.now();
  let lastYieldAt = startedAt;
  let budgetExhausted = false;

  // 预算或分片到期时让出；预算耗尽置位并返回 false
  const yieldIfDue = async (): Promise<boolean> => {
    if (options.now() - startedAt >= options.budgetMs) {
      budgetExhausted = true;
      return false;
    }
    if (options.now() - lastYieldAt >= options.sliceMs) {
      await options.yieldMacrotask();
      lastYieldAt = options.now();
    }
    return true;
  };

  // 复用分片核心推进同步生成器；分片用满或到 END_SLICE 即让出，预算耗尽则丢弃剩余
  const runGenerator = async (work: SlicedWork): Promise<void> => {
    for (;;) {
      if (runWorkSlice(work, { sliceMs: options.sliceMs, now: options.now })) {
        return;
      }
      if (!(await yieldIfDue())) {
        return;
      }
    }
  };

  return {
    slicer: { yieldIfDue, runGenerator },
    isBudgetExhausted: () => budgetExhausted,
  };
}

/**
 * 按预算顺序执行预热任务；任务失败与超时都收敛为结论，不向上抛
 *
 * @param options 预热运行选项
 * @returns 预热结论
 */
export async function runPreheatJobs(options: PreheatOptions): Promise<PreheatSummary> {
  const now = options.now ?? (() => performance.now());
  const yieldMacrotask = options.yieldMacrotask ?? yieldToEventLoop;
  const budgetMs = options.budgetMs ?? DEFAULT_PREHEAT_BUDGET_MS;
  const sliceMs = options.sliceMs ?? WORK_SLICE_MS;
  const { slicer, isBudgetExhausted } = createSlicer({ budgetMs, sliceMs, now, yieldMacrotask });
  const startedAt = now();

  const results: PreheatJobResult[] = [];
  for (const job of options.jobs) {
    // 预算在任务开始前已耗尽：后续任务不再执行
    if (now() - startedAt >= budgetMs) {
      results.push({ id: job.id, status: 'timeout' });
      continue;
    }
    try {
      await job.run(slicer);
      results.push({
        id: job.id,
        status: isBudgetExhausted() || now() - startedAt >= budgetMs ? 'timeout' : 'completed',
      });
    } catch (error) {
      options.onError?.(job.id, error);
      results.push({
        id: job.id,
        status: 'failed',
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return { results, budgetExhausted: results.some((item) => item.status === 'timeout') };
}

/** 预热器：幂等启动同一批预热任务 */
export interface PreheatRunner {
  /** 启动预热（幂等） */
  start: () => Promise<PreheatSummary>;
  /** 复位内部状态（仅测试使用） */
  reset: () => void;
}

/** 预热选项来源：静态选项或延迟求值的选项工厂 */
export type PreheatOptionsSource = PreheatOptions | (() => PreheatOptions | Promise<PreheatOptions>);

/**
 * 构造幂等预热器：进行中复用同一 Promise，完成后复用同一结论
 *
 * @param source 预热选项或选项工厂
 * @returns 预热器
 */
export function createPreheatRunner(source: PreheatOptionsSource): PreheatRunner {
  let inflight: Promise<PreheatSummary> | null = null;
  let settled: Promise<PreheatSummary> | null = null;

  return {
    start(): Promise<PreheatSummary> {
      if (settled) {
        return settled;
      }
      if (inflight) {
        return inflight;
      }
      const pending = Promise.resolve(typeof source === 'function' ? source() : source).then(
        (options) => runPreheatJobs(options),
      );
      inflight = pending;
      // 完成后把结论缓存为已决 Promise，并释放进行中引用
      void pending.then(
        (summary) => {
          settled = Promise.resolve(summary);
          inflight = null;
        },
        () => {
          inflight = null;
        },
      );
      return pending;
    },
    reset(): void {
      inflight = null;
      settled = null;
    },
  };
}
