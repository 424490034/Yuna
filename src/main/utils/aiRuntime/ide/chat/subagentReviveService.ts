/**
 * 子代理冷恢复执行核心：按初始记录重新派发一轮并回写记录。
 *
 * 依赖注入（工具集构建、任务列表、记录回写），便于脱离运行时单测。
 */

import type { SubagentInitRecord } from './subagentInitCore';

/** TaskCreate 工具最小形状 */
interface TaskCreateLike {
  /** 执行函数 */
  execute?: (input: Record<string, unknown>, options: { toolCallId: string }) => Promise<string>;
}

/** 冷恢复依赖 */
export interface SubagentReviveDeps {
  /** 按记录重建的工具集 */
  tools: Record<string, unknown>;
  /** 线程当前任务 id 列表 */
  listTaskIds: () => string[];
  /** 回写恢复结果（新任务 id） */
  markResumed: (record: SubagentInitRecord, resumedTaskId?: string) => Promise<void>;
}

/** 冷恢复结论 */
export interface SubagentReviveResult {
  /** 是否成功 */
  ok: boolean;
  /** 新任务 id */
  taskId?: string;
  /** 失败原因 */
  error?: string;
}

/**
 * 冷恢复单个子代理
 *
 * @param params 记录与依赖
 * @returns 恢复结论
 */
export async function reviveSubagentWithDeps(params: {
  record: SubagentInitRecord;
  deps: SubagentReviveDeps;
}): Promise<SubagentReviveResult> {
  const { record, deps } = params;
  const taskCreate = deps.tools.TaskCreate as TaskCreateLike | undefined;
  if (typeof taskCreate?.execute !== 'function') {
    return { ok: false, error: 'TaskCreate 不可用' };
  }
  const before = new Set(deps.listTaskIds());
  try {
    const text = await taskCreate.execute(
      {
        prompt: record.task,
        ...(record.subagentType ? { subagentType: record.subagentType } : {}),
        ...(record.keepAlive === true ? { keepAlive: true } : {}),
      },
      { toolCallId: `restore-${record.agentId}` },
    );
    if (text.trim().startsWith('error:')) {
      return { ok: false, error: text.trim() };
    }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  const created = deps.listTaskIds().find((id) => !before.has(id));
  await deps.markResumed(record, created).catch(() => undefined);
  return { ok: true, ...(created ? { taskId: created } : {}) };
}
