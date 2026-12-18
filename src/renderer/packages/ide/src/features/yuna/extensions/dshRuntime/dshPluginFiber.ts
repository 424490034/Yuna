/**
 * dshPluginFiber — 插件 effect 与生命周期作用域运行时（渲染层）。
 *
 * 官方语义（@deepseek-ai/cordis Fiber）：
 *   - ctx.effect(body) 立即执行 body，返回值按 disposer 收集（函数 / Promise<函数> /
 *     同步或异步迭代器逐条产出）；返回可调用且可 await 的释放器
 *   - ctx.inject(deps, cb) / ctx.plugin(fn) 返回 Fiber：await 等待装配完成（装配抛错则
 *     reject），.dispose 回收子作用域内全部 effect，并可参与 Promise.all
 *   - 同作用域内释放器逆序、逐个 await；重复调用返回同一任务
 */

/** 单个释放条目（同步或异步） */
export type DshDisposerEntry = () => unknown;

/** effect 返回的释放器：可调用、可 await、可 asyncDispose */
export interface DshDisposable {
  /** 释放全部已收集资源（幂等） */
  (): Promise<void>;
  /** 是否已释放 */
  readonly disposed: boolean;
  /** 显式异步释放协议 */
  [Symbol.asyncDispose]: () => Promise<void>;
}

/** 插件 fiber 本体（不实现 then，作为 await 决议结果避免 thenable 递归类型膨胀） */
export interface DshFiberCore {
  /** 是否已释放 */
  readonly disposed: boolean;
  /** 回收本作用域全部资源（幂等） */
  dispose(): Promise<void>;
  /** 等待装配完成（装配失败则 reject） */
  await(): Promise<DshFiberCore>;
}

/** 插件 fiber 句柄（官方 Fiber & PromiseLike 消费子集） */
export interface DshFiberHandle extends DshFiberCore, PromiseLike<DshFiberCore> {}

/** 当前活跃作用域（inject/plugin 回调同步执行期间指向子作用域） */
let activeBag: DshDisposerEntry[] | undefined;

/**
 * 读取当前有效作用域（活跃子作用域优先，否则回落调用方根作用域）
 *
 * @param fallback 回落作用域
 * @returns 作用域条目表
 */
export function currentDshBag(fallback: DshDisposerEntry[]): DshDisposerEntry[] {
  return activeBag ?? fallback;
}

/**
 * 在指定作用域内同步执行回调（嵌套作用域自动恢复）
 *
 * @param bag 作用域条目表
 * @param fn 回调
 * @returns 回调返回值
 */
export function runInDshBag<T>(bag: DshDisposerEntry[], fn: () => T): T {
  const previous = activeBag;
  activeBag = bag;
  try {
    return fn();
  } finally {
    activeBag = previous;
  }
}

/**
 * 判断值是否可迭代对象（排除字符串）
 *
 * @param value 候选值
 * @returns 是否可迭代
 */
function isIterableValue(value: unknown): value is Iterable<unknown> {
  return (
    value !== null
    && typeof value === 'object'
    && typeof (value as { [Symbol.iterator]?: unknown })[Symbol.iterator] === 'function'
  );
}

/**
 * 判断值是否为异步可迭代对象
 *
 * @param value 候选值
 * @returns 是否异步可迭代
 */
function isAsyncIterableValue(value: unknown): value is AsyncIterable<unknown> {
  return (
    value !== null
    && typeof value === 'object'
    && typeof (value as { [Symbol.asyncIterator]?: unknown })[Symbol.asyncIterator] === 'function'
  );
}

/**
 * 判断值是否为同步迭代器（generator / 手动 iterator）
 *
 * @param value 候选值
 * @returns 是否迭代器
 */
function isIteratorValue(value: unknown): value is Iterator<unknown> {
  return (
    value !== null
    && typeof value === 'object'
    && typeof (value as { next?: unknown }).next === 'function'
  );
}

/**
 * 把单个 effect 产出值登记为释放条目
 *
 * @param value effect 产出值（函数 / Promise<函数> / 迭代器 / 可迭代对象）
 * @param collect 释放条目收集器
 */
function collectDisposerValue(value: unknown, collect: (entry: DshDisposerEntry) => void): void {
  if (value === null || value === undefined) {
    return;
  }
  if (typeof value === 'function') {
    collect(value as DshDisposerEntry);
    return;
  }
  if (typeof (value as { then?: unknown }).then === 'function') {
    // info Promise<disposer>：释放时先等待其落地再调用（官方 AsyncEffect 语义）
    const promise = value as Promise<unknown>;
    collect(async () => {
      const resolved = await promise;
      if (typeof resolved === 'function') {
        await (resolved as DshDisposerEntry)();
      }
    });
    return;
  }
  if (isIteratorValue(value)) {
    // info 同步 generator：逐条推进并登记每个 yield 的释放器
    const iterator = value as Iterator<unknown> & { return?: () => unknown };
    let step = iterator.next();
    while (!step.done) {
      collectDisposerValue(step.value, collect);
      step = iterator.next();
    }
    return;
  }
  if (isAsyncIterableValue(value)) {
    // info 异步 generator：后台消费，期间收集的释放器随释放任务回收
    const entries: DshDisposerEntry[] = [];
    const consumer = (async (): Promise<void> => {
      for await (const item of value) {
        collectDisposerValue(item, (entry) => {
          entries.push(entry);
        });
      }
    })();
    collect(async () => {
      try {
        await consumer;
      } catch {
        // info 异步 effect 消费失败不阻断释放
      }
      for (const entry of [...entries].reverse()) {
        try {
          await entry();
        } catch {
          // info 单条释放失败继续其余
        }
      }
    });
    return;
  }
  if (isIterableValue(value)) {
    for (const item of value) {
      collectDisposerValue(item, collect);
    }
  }
}

/**
 * 按逆序逐个执行释放条目（幂等；单条失败不阻断其余）
 *
 * @param entries 释放条目表
 * @returns 释放完成 Promise
 */
export async function flushDshEntries(entries: DshDisposerEntry[]): Promise<void> {
  const pending = [...entries].reverse();
  entries.length = 0;
  for (const entry of pending) {
    try {
      const result = entry();
      // info 同步释放条目在本次迭代内即完成（卸载语义与官方一致：同步清理先落地），
      //      仅异步返回时等待其落地，避免全量释放被推迟到微任务后
      if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
        await result;
      }
    } catch (error) {
      console.warn('[dsh-fiber] 释放条目执行失败', error);
    }
  }
}

/**
 * 创建可调用且可 await 的释放器
 *
 * @param entries 释放条目表
 * @returns 释放器（幂等）
 */
export function createDshDisposable(entries: DshDisposerEntry[]): DshDisposable {
  let task: Promise<void> | undefined;
  const dispose = (): Promise<void> => {
    task ??= flushDshEntries(entries);
    return task;
  };
  const disposable = dispose as DshDisposable;
  Object.defineProperty(disposable, 'disposed', {
    get: () => task !== undefined,
    enumerable: true,
  });
  Object.defineProperty(disposable, Symbol.asyncDispose, {
    value: dispose,
    enumerable: false,
  });
  return disposable;
}

/**
 * 执行一个 effect 体并返回其释放器
 *
 * @param body effect 体（返回 disposer / Promise / 迭代器 / 可迭代对象）
 * @returns 释放器
 */
export function runDshEffect(body: () => unknown): DshDisposable {
  const entries: DshDisposerEntry[] = [];
  const collect = (entry: DshDisposerEntry): void => {
    entries.push(entry);
  };
  let result: unknown;
  try {
    result = body();
  } catch (error) {
    // info effect 体同步抛错：已收集内容原样保留并继续向上抛（官方同语义）
    void flushDshEntries(entries);
    throw error;
  }
  collectDisposerValue(result, collect);
  return createDshDisposable(entries);
}

/**
 * 创建子作用域 fiber（ctx.inject / ctx.plugin 的运行时）
 *
 * @param setup 装配回调（返回 effect 体结果）
 * @param parentBag 父作用域条目表（登记 fiber.dispose 以便父级级联回收）
 * @returns Fiber 句柄
 */
export function createDshFiber(
  setup: (bag: DshDisposerEntry[]) => unknown,
  parentBag: DshDisposerEntry[],
): DshFiberHandle {
  const bag: DshDisposerEntry[] = [];
  const disposable = createDshDisposable(bag);
  /** 装配期间的同步错误（同步装配立即抛出，异步装配转为 reject） */
  let setupResult: unknown;
  let syncError: unknown;
  let syncFailed = false;
  try {
    setupResult = runInDshBag(bag, () => setup(bag));
  } catch (error) {
    syncFailed = true;
    syncError = error;
  }
  /** 装配任务：等待回调返回值落地并收集其 effect 结果 */
  const ready: Promise<void> = syncFailed
    ? Promise.reject(syncError)
    : Promise.resolve(setupResult).then(
        (value) => {
          collectDisposerValue(value, (entry) => {
            bag.push(entry);
          });
        },
        (error) => {
          throw error;
        },
      );
  // info 未 await 的装配失败不应触发 unhandledRejection；await/ then 时仍按原错误 reject
  ready.catch(() => undefined);
  // info 本体与 thenable 外壳分离（官方 Fiber 语义）：await 结果解析到无 then 的本体，
  //      否则 Promise 决议会对返回自身的 thenable 无限吸收导致微任务风暴/OOM
  const core: DshFiberCore = {
    get disposed(): boolean {
      return disposable.disposed;
    },
    dispose: (): Promise<void> => disposable(),
    await: (): Promise<DshFiberCore> => ready.then(() => core),
  };
  const handle = Object.create(core) as DshFiberHandle;
  Object.defineProperty(handle, 'then', {
    value: (onfulfilled?: unknown, onrejected?: unknown): Promise<unknown> =>
      core.await().then(
        onfulfilled as ((value: DshFiberCore) => unknown) | undefined,
        onrejected as ((reason: unknown) => unknown) | undefined,
      ),
    enumerable: true,
  });
  // info 父作用域回收时级联释放子作用域
  parentBag.push(() => disposable());
  return handle;
}

/**
 * 创建作用域内生效的 effect 入口
 *
 * @param bag 作用域条目表
 * @returns effect 函数（登记进该作用域并返回独立释放器）
 */
export function createScopedDshEffect(
  bag: DshDisposerEntry[],
): (body: () => unknown, label?: string) => DshDisposable {
  return (body: () => unknown, label?: string): DshDisposable => {
    void label;
    // info effect 体内注册的槽位/事件等资源归属当前作用域（嵌套反代/槽位注入随作用域级联回收）
    const disposable = runInDshBag(bag, () => runDshEffect(body));
    bag.push(() => disposable());
    return disposable;
  };
}
