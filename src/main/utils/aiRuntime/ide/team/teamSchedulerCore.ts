/**
 * teamSchedulerCore — 团队任务调度策略纯核心（洋葱圈 Core 层）
 * 参考 Yuna teamTaskScheduler：对就绪任务按策略排序，编排器按序派发
 * 五种策略：fifo（默认）/ round-robin / least-busy / dependency-first / capability-match
 * capability-match 用专家画像关键词亲和度双向打分；dependency-first 用 BFS 统计全部间接下游
 */

/** 可调度任务最小接口（与 ideTeamOrchestrator 的 TeamCoreTask 结构兼容） */
export type SchedulableTask = {
  id: string;
  /** 任务依赖的前置任务 id 列表 */
  dependencies?: string[];
  /** 承接专家 id */
  expertId: string;
  /** 任务描述（capability-match 关键词亲和度素材） */
  description?: string;
};

/** 专家画像（capability-match 关键词亲和度素材；与编排器 IdeTeamExpert 结构兼容） */
export type SchedulerExpertProfile = {
  /** 专家 id */
  id: string;
  /** 专家名 */
  name: string;
  /** 专家 system prompt */
  systemPrompt?: string;
  /** 分派键 */
  assignmentKey?: string;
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

/** 调度增强上下文（缺省时 dependency-first/capability-match 退化为就绪集内可推断的信息） */
export type SchedulerRankContext = {
  /** 全量任务列表（dependency-first 的 BFS 需要全图才能统计全部间接下游） */
  allTasks?: ReadonlyArray<SchedulableTask>;
  /** 专家画像列表（capability-match 的关键词亲和度需要专家名/prompt/分派键） */
  specialists?: ReadonlyArray<SchedulerExpertProfile>;
};

/** 分词停用表（高频虚词不参与亲和度打分） */
const STOP_WORDS: ReadonlySet<string> = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'are', 'from', 'have',
  'will', 'your', 'you', 'can', 'all', 'each', 'when', 'then', 'they',
  'them', 'their', 'about', 'into', 'more', 'also', 'should', 'must',
]);

/** 从文本提取关键词（小写去重，长度大于 3 且非停用词） */
function extractKeywords(text: string): string[] {
  return [
    ...new Set(
      text
        .toLowerCase()
        .split(/\W+/)
        .filter((w) => w.length > 3 && !STOP_WORDS.has(w)),
    ),
  ];
}

/** 计算文本命中的关键词个数（子串包含匹配） */
function keywordScore(text: string, keywords: readonly string[]): number {
  const lower = text.toLowerCase();
  return keywords.reduce((acc, kw) => acc + (lower.includes(kw.toLowerCase()) ? 1 : 0), 0);
}

/**
 * 正向 BFS 统计 taskId 直接+间接阻塞的下游任务数（关键路径启发式）
 * @param taskId 起始任务 id
 * @param allTasks 全量任务列表（依赖反向邻接表从全图构建）
 */
function countBlockedDependents(taskId: string, allTasks: ReadonlyArray<SchedulableTask>): number {
  // info 任务 id 集合（悬空依赖引用剔除）
  const idSet = new Set(allTasks.map((t) => t.id));
  // info 依赖反向邻接表：前置任务 id → 依赖它的任务 id 列表
  const dependents = new Map<string, string[]>();
  for (const task of allTasks) {
    for (const depId of task.dependencies ?? []) {
      const list = dependents.get(depId) ?? [];
      list.push(task.id);
      dependents.set(depId, list);
    }
  }
  // info 队列 BFS：逐层收集全部可达下游
  const visited = new Set<string>();
  const queue: string[] = [taskId];
  while (queue.length > 0) {
    const current = queue.shift() as string;
    for (const next of dependents.get(current) ?? []) {
      if (!visited.has(next) && idSet.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return visited.size;
}

/**
 * capability-match：按任务与承接专家的关键词亲和度（双向）降序排序
 * @param ready 就绪任务列表
 * @param specialists 专家画像列表（name/systemPrompt/assignmentKey 为亲和度素材）
 */
function rankByCapabilityMatch<T extends SchedulableTask>(
  ready: T[],
  specialists: ReadonlyArray<SchedulerExpertProfile>,
): T[] {
  // info 每个专家的关键词画像（name + systemPrompt + assignmentKey）
  const agentKeywords = new Map<string, string[]>(
    specialists.map((s) => [
      s.id,
      extractKeywords(`${s.name} ${s.systemPrompt ?? ''} ${s.assignmentKey ?? ''}`),
    ]),
  );
  // info 任务亲和度 = 专家文本命中任务关键词数 + 任务文本命中专家关键词数（双向）
  const affinityOf = (task: T): number => {
    const expert = specialists.find((s) => s.id === task.expertId);
    if (!expert) {
      return 0;
    }
    const taskText = `${task.description ?? ''}`;
    const taskKeywords = extractKeywords(taskText);
    const expertText = `${expert.name} ${expert.systemPrompt ?? ''}`;
    return (
      keywordScore(expertText, taskKeywords) +
      keywordScore(taskText, agentKeywords.get(expert.id) ?? [])
    );
  };
  // info 降序排序（JS sort 稳定，同分保持原序）
  return [...ready].sort((a, b) => affinityOf(b) - affinityOf(a));
}

/**
 * 对就绪任务排序（不改变传入数组；返回排序后的新数组）
 * @param ready 就绪任务（依赖已满足；泛型承载 TeamCoreTask 等具体形状）
 * @param strategy 调度策略（非法值回退 fifo）
 * @param loads 专家负载表（least-busy 用）
 * @param completionByExpert 专家历史完成数（capability-match 无画像素材时的回退依据）
 * @param roundCursor round-robin 轮转游标（返回新游标）
 * @param context 调度增强上下文（全量任务图 / 专家画像；缺省时算法降级为就绪集内推断）
 */
export function rankReadyTasks<T extends SchedulableTask>(
  ready: T[],
  strategy: TaskSchedulingStrategy | undefined,
  loads: SchedulerExpertLoad,
  completionByExpert: Record<string, number> = {},
  roundCursor = 0,
  context: SchedulerRankContext = {},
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
      // info 有关键词素材时按亲和度双向打分；缺省回退历史完成数排序（经验权重）
      if (context.specialists && context.specialists.length > 0) {
        return { ranked: rankByCapabilityMatch(ready, context.specialists), nextCursor: roundCursor };
      }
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
      // info 依赖优先：BFS 统计全部间接下游（阻塞越多越优先，尽快解锁关键路径）
      const allTasks = context.allTasks ?? ready;
      const ranked = [...ready].sort((a, b) => {
        const da = countBlockedDependents(a.id, allTasks);
        const db = countBlockedDependents(b.id, allTasks);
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
