// info Effects 持久副作用队列：事务内入队、提交后执行、指数退避、有序 kind 阻塞后续
// info 六种 kind 各自一个 handler；Later 表示「现在不能跑」而非失败，不累加失败次数

import type { EffectsStore } from './effectsStore';
import type { HealthEntry } from './healthBoard';

/** 副作用种类（六种） */
export type EffectKind = 'assessment' | 'launch' | 'delivery' | 'relay' | 'notice' | 'reply';

/** 各 kind 的载荷形状 */
export interface EffectPayloads {
  /** 派发候选判定：key 为 Eval id */
  assessment: { triggerId: string };
  /** 启动 pending 派工：key 为 Assignment id */
  launch: { ticketId: string; assignmentId: string };
  /** 把工单等待中的输入交给运行中的派工：key 为 Ticket id */
  delivery: { ticketId: string };
  /** 把报告/候选 steer 进主会话：key 为请求 id */
  relay: { text: string };
  /** 注入通知到主会话，不唤醒它：key 命名所报内容 */
  notice: { value: Record<string, unknown>; summary: string };
  /** 通过 Source 发送一条消息：key 为消息 id（回执由 Outbox 持有） */
  reply: Record<string, never>;
}

/** 连续失败达到该次数时该 kind 的健康项报 error（与 Source 轮询阈值一致） */
export const FAILURES_BEFORE_ERROR = 3;

/** 表示「现在不能执行」，按初始退避重排但不计失败（如暂停、槽位满、等待前置消息） */
export class Later extends Error {
  constructor(detail?: string) {
    super(detail ?? 'Deferred: cannot run now');
    this.name = 'Later';
  }
}

/** 单个 kind 的 handler 与调度参数 */
export interface EffectHandler<K extends EffectKind> {
  /** 执行一个副作用 */
  run: (payload: EffectPayloads[K], key: string) => Promise<void>;
  /** 当前允许并发数；0 表示暂不执行（如处理被暂停） */
  limit: () => number;
  /** 初始与上限退避（毫秒） */
  retry: readonly [number, number];
  /** 是否严格按队列顺序（失败的一条阻塞同 kind 后续行） */
  ordered: boolean;
  /** 是否静默（失败不报健康 error；如 delivery 的失败已显示在工单上） */
  quiet: boolean;
}

/** handler 注册选项 */
export type EffectHandlerOptions<K extends EffectKind> = Partial<
  Pick<EffectHandler<K>, 'limit' | 'retry' | 'ordered' | 'quiet'>
>;

/** Effects 依赖 */
export interface EffectsDeps {
  /** 队列存储 */
  store: EffectsStore;
  /** 认领某 kind 的健康项 */
  claimHealth(kind: string): HealthEntry;
  /** 当前时刻（毫秒） */
  now?: () => number;
  /** 单轮最多取多少行（无序 kind） */
  batchSize?: number;
  /** 心跳间隔（毫秒）：驱动退避到期与延后行的自动重试，0 表示不启动心跳 */
  tickMs?: number;
}

/** Effects 对外接口 */
export interface Effects {
  /** 在调用方事务内入队（同 kind+key 合并，保持队列位置） */
  enqueue<K extends EffectKind>(kind: K, key: string, payload: EffectPayloads[K]): void;
  /** 注册某 kind 的 handler（每 kind 只能注册一次） */
  handle<K extends EffectKind>(
    kind: K,
    run: EffectHandler<K>['run'],
    options?: EffectHandlerOptions<K>,
  ): void;
  /** 是否还有某 kind（或指定 key）的待执行行 */
  pending(kind: EffectKind, key?: string): boolean;
  /** 丢弃某行（已在跑的尝试会正常结束） */
  cancel(kind: EffectKind, key: string): void;
  /** 开始处理 */
  start(): void;
  /** 请求跑一轮（并发请求自动合并） */
  kick(): void;
  /** 等待完全空闲（测试与优雅关停用） */
  idle(kind?: EffectKind): Promise<void>;
  /** 停止启动新任务并等待在跑的完成；待执行行留在库里等下次启动 */
  drain(): Promise<void>;
}

/** 一条在跑的任务 */
interface Task {
  kind: EffectKind;
  key: string;
  done: Promise<void>;
}

/**
 * 创建 Effects 队列。
 * @param deps 依赖
 * @returns 队列
 */
export function createEffects(deps: EffectsDeps): Effects {
  const { store } = deps;
  const now = deps.now ?? (() => Date.now());
  const batchSize = deps.batchSize ?? 16;
  /** 心跳间隔（0 表示不启动，测试可关掉以免干扰时钟注入） */
  const tickMs = deps.tickMs ?? 2_000;
  /** 心跳计时器 */
  let timer: ReturnType<typeof setInterval> | null = null;

  /** kind → handler */
  const handlers = new Map<EffectKind, EffectHandler<EffectKind>>();
  /** kind → 健康句柄 */
  const health = new Map<EffectKind, HealthEntry>();
  /** 在跑任务 */
  const tasks = new Set<Task>();
  /** 上次派发失败、下次成功需刷新的 kind */
  const broken = new Set<EffectKind>();
  /** 下一个队列序号（重启后从库内最大值续起） */
  let seq = store.maxSeq();
  /** 是否已登记一轮派发 */
  let scheduled = false;
  /** 是否已开始 */
  let started = false;
  /** 是否已停止 */
  let stopped = false;

  /** 上报某 kind 的健康 */
  const report = (kind: EffectKind): void => {
    const entry = health.get(kind);
    if (!entry) {
      return;
    }
    const stats = store.stats(kind);
    const failing =
      stats.attempts >= FAILURES_BEFORE_ERROR && handlers.get(kind)?.quiet !== true;
    const detail = stats.waiting
      ? `${stats.waiting} waiting since ${String(stats.since)}`
      : 'Nothing waiting';
    if (failing) {
      entry.set({
        state: 'error',
        detail: `${detail}; the last failure: ${String(stats.error)}`,
        at: new Date(now()).toISOString(),
      });
      return;
    }
    entry.set({ state: 'ready', detail, at: new Date(now()).toISOString() });
  };

  /** 派发一轮 */
  const dispatch = (): void => {
    if (!started || stopped) {
      return;
    }
    for (const [kind, handler] of handlers) {
      try {
        /** 该 kind 在跑的行 key */
        const running = new Set(
          [...tasks].filter((task) => task.kind === kind).map((task) => task.key),
        );
        const rows = store.listReady(
          kind,
          now(),
          batchSize + running.size,
          handler.ordered,
        );
        // info 有序 kind 在其最老一行未到期或正在跑时，阻塞后续全部行
        const ready =
          handler.ordered && running.size
            ? []
            : rows.filter((row) => row.due <= now() && !running.has(row.key));
        let room = ready.length ? handler.limit() - running.size : 0;
        for (const row of ready) {
          room -= 1;
          if (room < 0) {
            break;
          }
          void runOne(kind, handler, row.key, row.value, row.seq, row.generation, row.attempts);
        }
        if (broken.delete(kind)) {
          report(kind);
        }
      } catch (error) {
        failed(kind, error);
      }
    }
  };

  /** 记录派发异常 */
  const failed = (kind: EffectKind, error: unknown): void => {
    broken.add(kind);
    health.get(kind)?.set({
      state: 'error',
      detail: `The effect queue failed: ${String(error)}`,
      at: new Date(now()).toISOString(),
    });
  };

  /** 执行一行 */
  const runOne = async (
    kind: EffectKind,
    handler: EffectHandler<EffectKind>,
    key: string,
    value: string,
    rowSeq: number,
    generation: number,
    attempts: number,
  ): Promise<void> => {
    /** 本任务占位（用于 idle 等待与并发统计） */
    const task: Task = { kind, key, done: Promise.resolve() };
    tasks.add(task);

    task.done = (async (): Promise<void> => {
      /** 捕获的失败 */
      let failure: unknown;
      try {
        await handler.run(JSON.parse(value) as never, key);
      } catch (error) {
        failure = error;
      }
      // info 精确匹配 seq + generation：运行期间被替换或重排的行不被误删误改
      if (failure === undefined) {
        store.deleteExact(kind, key, rowSeq, generation);
      } else if (stopped) {
        // info 关停时保留在跑行，下次启动重试
      } else if (failure instanceof Later) {
        store.reschedule(kind, key, rowSeq, generation, now() + handler.retry[0]);
      } else {
        const delay = Math.min(
          handler.retry[1],
          handler.retry[0] * 2 ** Math.min(attempts, 16),
        );
        store.fail(
          kind,
          key,
          rowSeq,
          generation,
          String(failure).slice(0, 1000),
          now() + delay,
        );
      }
      if (!stopped) {
        report(kind);
      }
    })()
      .catch((error: unknown) => {
        failed(kind, error);
      })
      .finally(() => {
        tasks.delete(task);
        kick();
      });

    // 任务失败不阻塞派发链
    void task.done;
  };

  /** 请求跑一轮（并发请求合并为一次）；显式标注类型以打断与 runOne 的循环推断 */
  const kick: () => void = (): void => {
    if (scheduled) {
      return;
    }
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      dispatch();
    });
  };

  return {
    enqueue<K extends EffectKind>(kind: K, key: string, payload: EffectPayloads[K]): void {
      seq += 1;
      store.enqueue({
        kind,
        key,
        value: JSON.stringify(payload),
        seq,
        due: now(),
        since: new Date(now()).toISOString(),
      });
      kick();
    },

    handle<K extends EffectKind>(
      kind: K,
      run: EffectHandler<K>['run'],
      options: EffectHandlerOptions<K> = {},
    ): void {
      if (handlers.has(kind)) {
        throw new Error(`The ${kind} effects already have a handler`);
      }
      health.set(kind, deps.claimHealth(kind));
      const limit = options.limit ?? (() => 1);
      const retry = options.retry ?? ([2000, 60_000] as const);
      const ordered = options.ordered === true;
      const quiet = options.quiet === true;
      handlers.set(kind, {
        run: run as unknown as EffectHandler<EffectKind>['run'],
        // info 有序 kind 的并发恒为 1
        limit: ordered ? () => Math.min(1, limit()) : limit,
        retry,
        ordered,
        quiet,
      });
      report(kind);
      kick();
    },

    pending(kind: EffectKind, key?: string): boolean {
      return store.pending(kind, key);
    },

    cancel(kind: EffectKind, key: string): void {
      store.cancel(kind, key);
      report(kind);
    },

    start(): void {
      started = true;
      kick();
      // info 心跳驱动退避到期与延后行的自动重试；没有它，失败行的 due 设在未来后再无时机被唤醒
      if (!timer && tickMs > 0) {
        timer = setInterval(() => kick(), tickMs);
        // info 计时器不阻止进程退出
        if (typeof timer === 'object' && timer !== null && 'unref' in timer) {
          (timer as unknown as { unref: () => void }).unref();
        }
      }
    },

    kick,

    async idle(kind?: EffectKind): Promise<void> {
      // info 循环等待：期间可能有新任务被登记
      for (;;) {
        dispatch();
        const running = [...tasks]
          .filter((task) => kind === undefined || task.kind === kind)
          .map((task) => task.done);
        if (!running.length) {
          return;
        }
        await Promise.allSettled(running);
      }
    },

    async drain(): Promise<void> {
      stopped = true;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      await Promise.allSettled([...tasks].map((task) => task.done));
    },
  };
}
