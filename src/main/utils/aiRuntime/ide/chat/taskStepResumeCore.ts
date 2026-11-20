/**
 * taskStepResumeCore — 步骤图断点续跑纯核心。
 *
 * 语义：
 * - 进度记录与当前步骤图 prompt 全量一致时才视为同一轮步骤图；
 * - 已发送步骤不再重放，恢复后只派发未发送步骤；
 * - 旧记录无 sentStepIds 时按 sent 计数推导图序前缀（兼容旧会话）。
 */

/** 步骤进度快照（会话 entry 回放或运行期记录） */
export interface TaskStepProgressSnapshot {
  /** 全部步骤 prompt（图序） */
  prompts: readonly string[];
  /** 已发送步骤数 */
  sent: number;
  /** 已发送步骤 id（旧记录缺省） */
  sentStepIds?: readonly string[];
}

/** 续跑判定结果 */
export interface TaskStepResumePlan {
  /** 进度是否为当前步骤图的断点 */
  matched: boolean;
  /** 恢复后跳过的步骤 id（已发送，不重放） */
  resumedStepIds: string[];
}

/** 步骤图最小形状（只读 id 与 prompt） */
export interface TaskStepResumeNode {
  /** 步骤 id */
  id: string;
  /** 步骤 prompt */
  prompt: string;
}

/**
 * 判定进度是否匹配当前步骤图（prompt 数量与逐项内容一致）。
 *
 * @param progress 历史进度
 * @param graph 当前步骤图
 * @returns 是否匹配
 */
function matchesGraph(
  progress: TaskStepProgressSnapshot,
  graph: readonly TaskStepResumeNode[],
): boolean {
  if (progress.prompts.length !== graph.length) {
    return false;
  }
  return graph.every((step, index) => step.prompt === progress.prompts[index]);
}

/**
 * 解析断点续跑计划。
 *
 * @param progress 历史进度（缺省表示新运行）
 * @param graph 当前步骤图
 * @returns 匹配结论与需跳过的步骤 id
 */
export function resolveTaskStepResumePlan(
  progress: TaskStepProgressSnapshot | undefined,
  graph: readonly TaskStepResumeNode[],
): TaskStepResumePlan {
  if (!progress || !matchesGraph(progress, graph)) {
    return { matched: false, resumedStepIds: [] };
  }
  const graphIds = new Set(graph.map((step) => step.id));
  const boundedSent = Math.min(progress.sent, graph.length);
  // info 优先使用显式 id（并行图精确断点）；旧记录缺省时按图序前缀推导
  const candidates = progress.sentStepIds ?? graph.slice(0, boundedSent).map((step) => step.id);
  const resumedStepIds: string[] = [];
  const seen = new Set<string>();
  for (const id of candidates) {
    if (!graphIds.has(id) || seen.has(id)) {
      continue;
    }
    seen.add(id);
    resumedStepIds.push(id);
  }
  return { matched: true, resumedStepIds };
}
