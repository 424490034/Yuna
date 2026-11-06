/**
 * explorationConvergenceCore — 只读探索收敛提醒
 *
 * 目标：防止模型连续多轮 grep/read/find 而迟迟不进入写操作。
 * 连续只读工具结果达到阈值时，在 step 边界注入一次收敛提醒；
 * 写类工具、编辑、命令执行或委派子任务会重置计数。
 */

/** 连续只读工具结果的提醒阈值（与系统提示词「连续 6 次」一致） */
export const EXPLORATION_CONVERGENCE_READONLY_THRESHOLD = 6;

/** 每轮用户消息内最多提醒次数 */
export const EXPLORATION_CONVERGENCE_MAX_PER_CYCLE = 3;

/** 视为“已进入执行”的工具名（写文件、编辑、命令、委派） */
export const EXPLORATION_CONVERGENCE_EXECUTION_TOOLS: readonly string[] = [
  'write',
  'write_file',
  'edit',
  'edit_file',
  'bash',
  'run_command',
  'terminal',
  'TaskCreate',
  // info 待办清单更新属于写操作：重置只读连续计数
  'TodoWrite',
];

/**
 * 判定工具是否为「已进入执行」的执行类工具
 * @param toolName 工具名
 * @returns 命中写文件、编辑、命令、委派或待办清单工具时为 true
 */
export function isExplorationExecutionTool(toolName: string): boolean {
  return EXPLORATION_CONVERGENCE_EXECUTION_TOOLS.includes(toolName);
}

/** 构造探索收敛提醒文本 */
export function buildExplorationConvergenceNotice(readonlyCount: number): string {
  return (
    '[探索收敛提醒] 已连续 ' +
    `${readonlyCount} 次只读工具调用，仍没有文件修改或命令执行。` +
    '立即停止扩大检索范围：直接编辑已知目标、派发子任务，或明确报告阻塞；' +
    '禁止继续用更多 grep/read 代替决策，也不要为了确认已读内容重复读取同一文件。'
  );
}

/**
 * 只读探索收敛跟踪器
 *
 * onToolResult 逐条消费 step 的工具结果；takeNotice 在 step 边界查询是否触发。
 */
export class ExplorationConvergenceTracker {
  /** 连续只读工具结果数 */
  private readonlyStreak = 0;

  /** 本轮已提醒次数 */
  private notices = 0;

  /** 重置本轮计数（新用户消息或新 cycle 时调用） */
  reset(): void {
    this.readonlyStreak = 0;
    this.notices = 0;
  }

  /**
   * 记录一次工具结果
   * @param toolName 工具名
   * @param isError 工具是否失败（失败不重置执行计数）
   * @returns 执行类工具返回 execution-started，其余返回 null
   */
  onToolResult(toolName: string, isError: boolean): 'execution-started' | null {
    if (isExplorationExecutionTool(toolName)) {
      this.readonlyStreak = 0;
      return 'execution-started';
    }
    if (!isError) {
      this.readonlyStreak += 1;
    }
    return null;
  }

  /**
   * 查询是否触发收敛提醒
   * @returns 提醒文本；未达阈值或本轮次数用尽返回 null
   */
  takeNotice(): string | null {
    if (this.readonlyStreak < EXPLORATION_CONVERGENCE_READONLY_THRESHOLD) {
      return null;
    }
    if (this.notices >= EXPLORATION_CONVERGENCE_MAX_PER_CYCLE) {
      return null;
    }
    const text = buildExplorationConvergenceNotice(this.readonlyStreak);
    this.readonlyStreak = 0;
    this.notices += 1;
    return text;
  }
}
