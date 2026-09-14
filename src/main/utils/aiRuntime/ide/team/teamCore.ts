/**
 * teamCore — IDE 团队编排纯逻辑（DAG 拓扑排序 + 状态机转移 + 修订 diff）
 *
 * 无 Electron/Node 依赖，供 ideTeamOrchestrator 落地与单测使用。
 * 阶段契约对齐渲染层 TeamSessionPhase（useTeamSession.ts）：
 *   researching → planning → preflight(可选) → proposing → executing
 *   → reviewing → synthesizing → delivering；任意阶段 → cancelled（终态）
 */

/** 编排任务（渲染层 team_task_created 载荷同构） */
export interface TeamCoreTask {
  /** 任务 id（rev-<n>-t<seq>） */
  id: string;
  /** 承接专家 id（TeamExpertConfig.id） */
  expertId: string;
  /** 分派键（同名专家多实例区分；缺省=expertId） */
  expertAssignmentKey?: string;
  /** 专家展示名 */
  expertName: string;
  /** 角色类型 */
  roleType: 'team_lead' | 'frontend' | 'backend' | 'qa' | 'reviewer' | 'custom';
  /** 任务描述 */
  description: string;
  /** 任务状态（blocked=等待依赖完成，可观测区分于就绪 pending） */
  status: 'pending' | 'blocked' | 'in_progress' | 'completed' | 'failed' | 'revision';
  /** 依赖任务 id 列表 */
  dependencies: string[];
  /** 验收标准 */
  acceptanceCriteria?: string[];
  /** 执行结果（完成/失败时回填） */
  result?: string;
  /** 任务类型（discuss=纯讨论强制只读工具；deliver=交付类；缺省 deliver） */
  kind?: 'discuss' | 'deliver';
  /** 专家完整输出归档（done 时回填；恢复后详情面板重建 workflow 用） */
  transcript?: string[];
}

/** 团队阶段（渲染层 TeamSessionPhase 同构） */
export type TeamPhase =
  | 'researching'
  | 'planning'
  | 'preflight'
  | 'proposing'
  | 'executing'
  | 'reviewing'
  | 'synthesizing'
  | 'delivering'
  | 'cancelled';

/** 是否终态（仅 cancelled） */
export function isTerminalPhase(phase: TeamPhase): boolean {
  return phase === 'cancelled';
}

/** 阶段线性序（用于转移合法性判断） */
const PHASE_ORDER: Record<TeamPhase, number> = {
  researching: 0,
  planning: 1,
  preflight: 2,
  proposing: 3,
  executing: 4,
  reviewing: 5,
  synthesizing: 6,
  delivering: 7,
  cancelled: 99,
};

/**
 * 阶段转移合法性：仅允许线性前进（可跳过 preflight）或转 cancelled
 * 同阶段重复转移返回 true（幂等推送；状态机初始阶段已落库时仍需向渲染层推送一次）
 * @param from 当前阶段
 * @param to 目标阶段
 */
export function canTransitionPhase(from: TeamPhase, to: TeamPhase): boolean {
  if (isTerminalPhase(from)) {
    return false;
  }
  if (to === 'cancelled') {
    return true;
  }
  if (from === to) {
    return true;
  }
  // info 重规划回流：escalation/评审驱动的 replan 允许从执行/评审阶段回到 planning（独立预算控制次数）
  if (to === 'planning' && (from === 'executing' || from === 'reviewing')) {
    return true;
  }
  // info 线性前进；禁止回退与乱序
  return PHASE_ORDER[to] > PHASE_ORDER[from];
}

/**
 * DAG 拓扑排序（Kahn 算法）
 * - 未知依赖剔除（防悬空阻塞）
 * - 环内任务剔除（返回结果仅含无环部分）
 * - 零入度任务按输入顺序先输出（保证就绪任务先被消费）
 */
export function topoSortTasks<T extends { id: string; dependencies: ReadonlyArray<string> }>(
  tasks: T[],
): T[] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const idSet = new Set(byId.keys());
  // info 入度表（仅统计存在于任务集内的依赖）
  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();
  for (const task of tasks) {
    const validDeps = task.dependencies.filter((d) => idSet.has(d) && d !== task.id);
    inDegree.set(task.id, validDeps.length);
    for (const dep of validDeps) {
      const list = dependents.get(dep) ?? [];
      list.push(task.id);
      dependents.set(dep, list);
    }
  }
  // info 队列初始化：零入度任务按输入顺序
  const queue = tasks.filter((t) => (inDegree.get(t.id) ?? 0) === 0).map((t) => t.id);
  const sorted: T[] = [];
  while (queue.length > 0) {
    const id = queue.shift() as string;
    const task = byId.get(id);
    if (!task) continue;
    sorted.push(task);
    for (const next of dependents.get(id) ?? []) {
      const d = (inDegree.get(next) ?? 0) - 1;
      inDegree.set(next, d);
      if (d === 0) {
        queue.push(next);
      }
    }
  }
  return sorted;
}

/**
 * 计算就绪任务集：pending 且依赖全部 completed/revision
 * revision 为升级兜底终态，视同已满足（下游任务照常就绪）；
 * 依赖 failed 的任务不自动失败（保持阻塞，由 lead 在汇总阶段说明）
 */
export function computeReadyTasks(tasks: TeamCoreTask[]): TeamCoreTask[] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  return tasks.filter((task) => {
    if (task.status !== 'pending') {
      return false;
    }
    return task.dependencies.every((dep) => {
      const status = byId.get(dep)?.status;
      return status === 'completed' || status === 'revision';
    });
  });
}

/** blocked 观测状态变更（推送 team_task_status 用） */
export interface BlockedStatusChange {
  /** 任务 id */
  taskId: string;
  /** 承接专家 id */
  expertId: string;
  /** 变更后的观测状态 */
  status: 'blocked' | 'pending';
}

/**
 * 同步 blocked 观测状态（对齐 Async TeamTaskQueue 显式 blocked 语义）：
 * pending 且依赖未满足 → blocked；blocked 且依赖已满足（completed/revision）→ 回 pending。
 * 只触碰 pending/blocked 两态，不干扰执行中的状态流转。
 * @returns 本次状态变更集（调用方推送 team_task_status 事件）
 */
export function syncBlockedStatus(tasks: TeamCoreTask[]): BlockedStatusChange[] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const changes: BlockedStatusChange[] = [];
  for (const task of tasks) {
    const depsMet = task.dependencies.every((dep) => {
      const status = byId.get(dep)?.status;
      return status === 'completed' || status === 'revision';
    });
    if (task.status === 'pending' && !depsMet) {
      task.status = 'blocked';
      changes.push({ taskId: task.id, expertId: task.expertId, status: 'blocked' });
    } else if (task.status === 'blocked' && depsMet) {
      task.status = 'pending';
      changes.push({ taskId: task.id, expertId: task.expertId, status: 'pending' });
    }
  }
  return changes;
}

/** 修订候选任务（lead 修订输出的宽松形状） */
export interface RevisionCandidateTask {
  /** 专家 id */
  expertId: string;
  /** 专家展示名 */
  expertName?: string;
  /** 角色类型 */
  roleType?: TeamCoreTask['roleType'];
  /** 任务描述 */
  task: string;
  /** 依赖任务 id 列表 */
  dependencies?: string[];
  /** 验收标准 */
  acceptanceCriteria?: string[];
  /** 任务类型（discuss 保留只读语义） */
  kind?: 'discuss' | 'deliver';
}

/** 修订 diff 结果 */
export interface RevisionDiffResult {
  /** 保留的任务 id（当前列表中匹配成功的） */
  keptTaskIds: string[];
  /** 被移除的任务 id（当前列表中未被修订保留的） */
  removedTaskIds: string[];
  /** 新增任务（修订列表中无法匹配当前任务的） */
  addedTasks: RevisionCandidateTask[];
}

/**
 * 修订任务 diff：按专家键 + 描述文本匹配判定保留/移除/新增
 * 匹配规则：专家键（小写归一）相同且描述文本一致视为同一任务（保留）
 */
export function diffRevisionTasks(
  current: TeamCoreTask[],
  revised: RevisionCandidateTask[],
): RevisionDiffResult {
  const currentKeys = new Map(
    current.map(
      (t) => [`${t.expertId.trim().toLowerCase()}::${t.description.trim()}`, t.id] as const,
    ),
  );
  const revisedKeys = new Set(
    revised.map((r) => `${r.expertId.trim().toLowerCase()}::${r.task.trim()}`),
  );
  const keptTaskIds: string[] = [];
  const removedTaskIds: string[] = [];
  for (const [key, id] of currentKeys) {
    if (revisedKeys.has(key)) {
      keptTaskIds.push(id);
    } else {
      removedTaskIds.push(id);
    }
  }
  // info 修订列表中未被当前任务匹配到的键 → 新增任务
  const addedTasks = revised.filter(
    (r) => !currentKeys.has(`${r.expertId}::${r.task.trim()}`),
  );
  return { keptTaskIds, removedTaskIds, addedTasks };
}

