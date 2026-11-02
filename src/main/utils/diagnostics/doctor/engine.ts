// info 诊断纯执行引擎：前置分层、单项超时、整次取消、阻塞跳过级联、lane 并发限流
// info 引擎对检查目录与宿主环境零依赖，可用任意 id 集合独立测试

import PQueue from 'p-queue';

// info 引擎输入的检查形状（与检查目录解耦，Id 用泛型支撑独立测试）
export interface EngineCheck<Id extends string, Outcome> {
  readonly id: Id;
  readonly requires: readonly Id[];
  readonly timeoutMs: number;
  // info 同一 lane 的检查受 laneLimits 并发上限约束，未限流的 lane 无界并发
  readonly lane: string;
  run(signal: AbortSignal): Promise<Outcome>;
}

// info 引擎输出：业务结论 + skip（被前置阻塞）/ error（超时或抛错）
export type EngineResult<Id extends string, Outcome> = { readonly id: Id; readonly durationMs: number } & (
  | Outcome
  | { readonly status: 'skip'; readonly skippedBy: Id }
  | { readonly status: 'error'; readonly message: string }
);

// info 准入结果：run 正常执行 / defer 暂缓（等待外部确认）/ settled 直接落结论
export type EngineAdmission<Outcome> =
  | { readonly status: 'run' | 'defer' }
  | { readonly status: 'settled'; readonly outcome: Outcome };

export interface EngineOptions<Id extends string, Outcome> {
  readonly checks: readonly EngineCheck<Id, Outcome>[];
  // info 续跑时已完成的结论（如确认流恢复），暂缓项与其依赖项不会执行
  readonly initialResults?: readonly EngineResult<Id, Outcome>[];
  // info 执行前准入钩子（确认流挂载点）
  readonly admit?: (id: Id) => Promise<EngineAdmission<Outcome>>;
  // info 取消整次运行：执行中的探测收到 abort，未启动的按 error 落地
  readonly signal?: AbortSignal;
  readonly laneLimits?: Readonly<Record<string, number>>;
  readonly onStart?: (id: Id) => void;
  readonly onResult?: (result: EngineResult<Id, Outcome>) => void;
  readonly now?: () => number;
}

// info 取消时的统一错误文案
export const CANCELED_MESSAGE = 'Canceled';

// info 阻塞性状态：前置依赖落入这些状态时，依赖项级联跳过
const BLOCKING_STATUSES: ReadonlySet<string> = new Set(['fail', 'error', 'skip']);

// info 前置依赖不满足时抛出的引擎级错误
export class DoctorEngineError extends Error {}

/**
 * Kahn 分层：按 requires 拓扑排序切层，逐层并发执行。
 * 未知依赖与循环依赖直接抛错（目录声明错误应在开发期暴露）。
 */
function layer<Id extends string, Outcome>(
  checks: readonly EngineCheck<Id, Outcome>[],
): EngineCheck<Id, Outcome>[][] {
  const byId = new Map(checks.map((check) => [check.id, check]));
  const remaining = new Map(
    checks.map((check) => [check.id, check.requires.filter((dep) => byId.has(dep))]),
  );
  for (const check of checks) {
    for (const dep of check.requires) {
      if (!byId.has(dep)) throw new DoctorEngineError(`检查 "${check.id}" 依赖未收录的检查 "${dep}"`);
    }
  }
  const layers: EngineCheck<Id, Outcome>[][] = [];
  while (remaining.size > 0) {
    const ready = [...remaining].filter(([, deps]) => deps.length === 0).map(([id]) => id);
    if (ready.length === 0) {
      throw new DoctorEngineError(`检查前置依赖存在循环: ${[...remaining.keys()].join(', ')}`);
    }
    layers.push(ready.map((id) => byId.get(id)!));
    for (const id of ready) remaining.delete(id);
    for (const [id, deps] of remaining) {
      remaining.set(id, deps.filter((dep) => !ready.includes(dep)));
    }
  }
  return layers;
}

// info 单项探测：业务超时与运行取消合并为同一信号，忽略信号的探测也能按截止落地
// info deadline 以单一定时器 + 监听器实现（不用 timers/promises sleep：竞速落选后的延迟拒绝会成为未处理异常）
async function probe<Outcome>(
  check: EngineCheck<string, Outcome>,
  runSignal: AbortSignal | undefined,
  now: () => number,
): Promise<{ durationMs: number } & (Outcome | { status: 'error'; message: string })> {
  const started = now();
  const signalController = new AbortController();
  let timedOut = false;
  let canceled = false;
  // info deadline promise：超时或取消时拒绝；竞速结束后定时器清理，拒绝路径均被 race 消费
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onRunAbort: (() => void) | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      signalController.abort();
      reject(new Error(`检查超时（${check.timeoutMs}ms）`));
    }, check.timeoutMs);
    onRunAbort = () => {
      canceled = true;
      signalController.abort();
      reject(new Error(CANCELED_MESSAGE));
    };
    runSignal?.addEventListener('abort', onRunAbort, { once: true });
  });
  try {
    const outcome = await Promise.race([Promise.resolve(check.run(signalController.signal)), deadline]);
    return { ...outcome, durationMs: now() - started };
  } catch (error) {
    // info 取消优先上报取消原因，其次超时，最后透传业务错误
    const message = canceled
      ? CANCELED_MESSAGE
      : timedOut
        ? `检查超时（${check.timeoutMs}ms）`
        : error instanceof Error
          ? error.message
          : String(error);
    return { status: 'error', message, durationMs: now() - started };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (onRunAbort) runSignal?.removeEventListener('abort', onRunAbort);
  }
}

// info 执行全部检查：逐层并发，报告条目顺序与目录声明一致
export async function runDoctorChecks<Id extends string, Outcome extends { readonly status: string }>(
  options: EngineOptions<Id, Outcome>,
): Promise<EngineResult<Id, Outcome>[]> {
  const now = options.now ?? (() => performance.now());
  const lanes = new Map(
    Object.entries(options.laneLimits ?? {}).map(([name, concurrency]) => [name, new PQueue({ concurrency })]),
  );
  const results = new Map<Id, EngineResult<Id, Outcome>>(
    options.initialResults?.map((result) => [result.id, result]),
  );

  // info 结论落地统一出口：写表 + 进度回调
  const settle = (result: EngineResult<Id, Outcome>) => {
    results.set(result.id, result);
    options.onResult?.(result);
  };

  // info 逐层执行：同层并发跑完再进下一层（前置结论已就绪）
  for (const checks of layer(options.checks)) {
    await Promise.all(
      checks.map(async (check) => {
        // info 已有结论（initialResults 恢复）或前置未齐（同层暂缓项）的直接跳过
        if (results.has(check.id)) return;
        if (check.requires.some((id) => !results.has(id))) return;
        // info 前置依赖落入阻塞态 → 级联跳过（记录阻塞来源供展示）
        const blocker = check.requires.find((dep) => BLOCKING_STATUSES.has(results.get(dep)?.status ?? ''));
        if (blocker !== undefined) {
          settle({ id: check.id, status: 'skip', skippedBy: blocker, durationMs: 0 });
          return;
        }
        if (options.signal?.aborted) {
          settle({ id: check.id, status: 'error', message: CANCELED_MESSAGE, durationMs: 0 });
          return;
        }
        // info 准入钩子：defer 暂缓等待确认流；settled 直接采用外部结论
        if (options.admit) {
          try {
            const admission = await options.admit(check.id);
            if (admission.status === 'defer') return;
            if (admission.status === 'settled') {
              settle({ id: check.id, ...admission.outcome, durationMs: 0 });
              return;
            }
          } catch (error) {
            settle({
              id: check.id,
              status: 'error',
              message: error instanceof Error ? error.message : String(error),
              durationMs: 0,
            });
            return;
          }
        }
        const lane = lanes.get(check.lane);
        const run = () => {
          if (options.signal?.aborted) {
            return Promise.resolve({ status: 'error' as const, message: CANCELED_MESSAGE, durationMs: 0 });
          }
          options.onStart?.(check.id);
          return probe(check, options.signal, now);
        };
        settle({ id: check.id, ...(lane ? await lane.add(run) : await run()) });
      }),
    );
  }
  // info 逐层执行全部检查；输出顺序跟随入参声明，便于报告按目录顺序阅读
  return [...new Set(options.checks.map((check) => check.id))].flatMap((id) => {
    const result = results.get(id);
    return result ? [result] : [];
  });
}
