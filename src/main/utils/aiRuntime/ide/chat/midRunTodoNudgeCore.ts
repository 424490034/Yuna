/**
 * midRunTodoNudgeCore — 主轮中途待办校准提醒纯核心
 *
 * 长任务连续发生写类操作（编辑/写文件/执行命令）却长时间未更新 todo 时，
 * 在 step 边界注入一条隐藏提醒，让模型重新校准计划、更新待办状态。
 * 未被响应的提醒按指数退避拉开间隔（12、24、48、96，此后每 192 次写操作），
 * 避免提醒两次后彻底沉默导致待办长期陈旧；成功写入 todo 会重置退避。
 * 零运行时依赖，供主轮 prepareStep 与单测共享。
 */

/** 触发提醒所需的「自上次 todo 更新以来的写操作数」阈值 */
export const MID_RUN_NUDGE_MUTATION_THRESHOLD = 12;

/** 退避翻倍次数上限（12 → 24 → 48 → 96 → 192 后维持 192） */
export const MID_RUN_NUDGE_BACKOFF_DOUBLINGS = 4;

/**
 * 计算第 n 次提醒的突变阈值（指数退避）
 *
 * 未响应提醒每多一次就把触发间隔翻倍，封顶后保持稳定节奏，
 * 让长任务仍能收到提醒而不会在每个阈值上反复打扰。
 *
 * @param nudgeCount 本周期已触发的提醒次数
 * @returns 本次触发所需的写操作数
 */
export function midRunNudgeThreshold(nudgeCount: number): number {
  const doublings = Math.min(Math.max(0, nudgeCount), MID_RUN_NUDGE_BACKOFF_DOUBLINGS);
  return MID_RUN_NUDGE_MUTATION_THRESHOLD * 2 ** doublings;
}

/** 计入突变的写类工具名（yuan IDE 原生工具面；仅统计成功结果） */
export const MID_RUN_NUDGE_MUTATING_TOOLS: readonly string[] = [
  'edit_file',
  'write_file',
  'run_command',
  'terminal',
  // info 文件生命周期工具：删除/移动/复制/建目录（写类突变）
  'delete_path',
  'move_path',
  'copy_path',
  'create_directory',
];

/** todo 写入工具名（出现即清零突变计数：视为已重新校准计划） */
const TODO_TOOL_NAME = 'TodoWrite';

/**
 * 判定工具结果是否为失败（用于突变计数只统计成功写操作）：
 * 兼容 AI SDK 的 error-text / error-json 输出形态与旧版 isError 字段。
 */
export function isToolResultFailure(output: unknown): boolean {
  if (!output || typeof output !== 'object') {
    return false;
  }
  const record = output as { type?: unknown; isError?: unknown; value?: unknown };
  if (record.isError === true) {
    return true;
  }
  if (record.type === 'error-text' || record.type === 'error-json') {
    return true;
  }
  // info 代理层把 isError 结果转成纯文本时，保留 error: 前缀供失败判定识别
  return (
    record.type === 'text' &&
    typeof record.value === 'string' &&
    /^\s*error[:：]/i.test(record.value)
  );
}

/** 构造中途待办提醒文案（含未完成项数） */
export function buildMidRunTodoNudge(incompleteCount: number): string {
  const plural = incompleteCount !== 1 ? 's' : '';
  return (
    '<system-reminder>\n' +
    `${incompleteCount} todo item${plural} still open. ` +
    'If you finished a task since last `TodoWrite` update, mark it done now so progress stays visible; otherwise keep working.\n' +
    '</system-reminder>'
  );
}

/**
 * 中途提醒跟踪器（每用户消息周期一个实例）。
 * onToolResult 逐条喂入工具结果；takeNudge 在 step 边界询问是否触发。
 */
export class MidRunTodoNudgeTracker {
  /** 自上次 todo 更新以来的写操作数 */
  private mutations = 0;

  /** 本周期内已触发提醒次数 */
  private nudges = 0;

  /** 重置整个周期（新用户消息到来时调用） */
  reset(): void {
    this.mutations = 0;
    this.nudges = 0;
  }

  /**
   * 记录一次工具结果：成功的 TodoWrite 写入清零突变计数与退避；
   * 成功的写类工具累加计数；失败结果不计（未真正改变工作区）。
   */
  onToolResult(toolName: string, isError: boolean): void {
    if (toolName === TODO_TOOL_NAME) {
      this.mutations = 0;
      // info 只有真正落地的 todo 写入才算「已响应提醒」；失败写入不能重置退避
      if (!isError) {
        this.nudges = 0;
      }
      return;
    }
    if (!isError && MID_RUN_NUDGE_MUTATING_TOOLS.includes(toolName)) {
      this.mutations += 1;
    }
  }

  /**
   * 询问是否触发提醒：达本次退避阈值 + 存在未完成待办 → 返回提醒文案并计数。
   * 否则返回 null（不注入）。
   */
  takeNudge(incompleteCount: number): string | null {
    if (incompleteCount <= 0) {
      return null;
    }
    if (this.mutations < midRunNudgeThreshold(this.nudges)) {
      return null;
    }
    this.mutations = 0;
    this.nudges += 1;
    return buildMidRunTodoNudge(incompleteCount);
  }
}
