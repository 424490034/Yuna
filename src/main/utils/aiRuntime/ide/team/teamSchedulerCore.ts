/**
 * teamSchedulerCore — 团队任务调度策略纯核心（洋葱圈 Core 层）
 * 参考 Yuna teamTaskScheduler：对就绪任务按策略排序，编排器按序派发
 * 五种策略：fifo（默认）/ round-robin / least-busy / dependency-first / capability-match
 */

/** 可调度任务最小接口（与 ideTeamOrchestrator 的 TeamCoreTask 结构兼容） */
export type SchedulableTask = {
  id: string;
  /** 任务依赖的前置任务 id 列表 */
  dependencies?: string[];
  /** 承接专家 id */
  expertId: string;
};

/** 专家负载（活跃任务计数） */
export type SchedulerExpertLoad = {
  /** 专家 id → 运行中任务数 */
  [expertId: string]: number;
};

/** 调度策略（与渲染层 TeamSettings.taskSchedulingStrategy 枚举对齐） */
export type TaskSchedulingStrategy =
  | 'fifo'
  | 'round-robin'
  | 'least-busy'
  | 'dependency-first'
  | 'capability-match';

/**
 * 对就绪任务排序（不改变传入数组；返回排序后的新数组）
 * @param ready 就绪任务（依赖已满足；泛型承载 TeamCoreTask 等具体形状）
 * @param strategy 调度策略（非法值回退 fifo）
 * @param loads 专家负载表（least-busy 用）
 * @param completionByExpert 专家历史完成数（capability-match 用）
 * @param roundCursor round-robin 轮转游标（返回新游标）
 */
export function rankReadyTasks<T extends SchedulableTask>(
  ready: T[],
  strategy: TaskSchedulingStrategy | undefined,
  loads: SchedulerExpertLoad,
  completionByExpert: Record<string, number> = {},
  roundCursor = 0,
): { ranked: T[]; nextCursor: number } {
  if (ready.length <= 1) {
    return { ranked: [...ready], nextCursor: roundCursor };
  }
  switch (strategy) {
    case 'least-busy': {
      const ranked = [...ready].sort((a, b) => {
        const la = loads[a.expertId] ?? 0;
        const lb = loads[b.expertId] ?? 0;
        if (la !== lb) {
          return la - lb;
        }
        return ready.indexOf(a) - ready.indexOf(b);
      });
      return { ranked, nextCursor: roundCursor };
    }
    case 'capability-match': {
      // info 能力匹配：优先派给历史完成数多的专家（经验权重），同分保持原序
      const ranked = [...ready].sort((a, b) => {
        const ca = completionByExpert[a.expertId] ?? 0;
        const cb = completionByExpert[b.expertId] ?? 0;
        if (ca !== cb) {
          return cb - ca;
        }
        return ready.indexOf(a) - ready.indexOf(b);
      });
      return { ranked, nextCursor: roundCursor };
    }
    case 'dependency-first': {
      // info 依赖优先：下游任务（被依赖多）优先，尽快解锁后继
      const dependentsOf = (id: string): number =>
        ready.filter((t) => (t.dependencies ?? []).includes(id)).length;
      const ranked = [...ready].sort((a, b) => {
        const da = dependentsOf(a.id);
        const db = dependentsOf(b.id);
        if (da !== db) {
          return db - da;
        }
        return ready.indexOf(a) - ready.indexOf(b);
      });
      return { ranked, nextCursor: roundCursor };
    }
    case 'round-robin': {
      // info 轮转：按专家去重轮询（同专家任务错开），游标跨轮次持久
      const byExpert = new Map<string, T[]>();
      for (const t of ready) {
        const list = byExpert.get(t.expertId) ?? [];
        list.push(t);
        byExpert.set(t.expertId, list);
      }
      const expertIds = [...byExpert.keys()];
      const ranked: T[] = [];
      let cursor = roundCursor;
      let remaining = ready.length;
      while (remaining > 0) {
        const expertId = expertIds[cursor % expertIds.length];
        const list = byExpert.get(expertId);
        if (list && list.length > 0) {
          ranked.push(list.shift()!);
          remaining -= 1;
        }
        cursor += 1;
      }
      return { ranked, nextCursor: cursor };
    }
    default: {
      // info fifo：保持就绪计算顺序
      return { ranked: [...ready], nextCursor: roundCursor };
    }
  }
}
