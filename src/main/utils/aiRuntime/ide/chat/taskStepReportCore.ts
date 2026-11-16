/**
 * taskStepReportCore — 步骤报告文本与去重判定（纯函数，无 IO）。
 *
 * 每个步骤完成后，把该步交付物整理为 spawner 下一轮可读的进度消息；
 * 失败步骤只发失败/受阻说明，不发成功报告；最后一步的交付物作为运行结果，不重复投递。
 */

/** 步骤报告种类：进度（完成交付物）或失败/受阻 */
export type TaskStepReportKind = 'progress' | 'failure';

/** 单条步骤报告（投递给派生方的模型可见消息） */
export interface TaskStepReport {
  /** 步骤 id */
  stepId: string;
  /** 报告种类 */
  kind: TaskStepReportKind;
  /** 消息正文（带信封，声明系统进度语义） */
  text: string;
}

/** 报告信封开始标记 */
const REPORT_OPEN = '<task-step-report';

/** 报告结束标记 */
const REPORT_CLOSE = '</task-step-report>';

/** 步骤位置文本（1 基序号/总数） */
function stepPosition(index: number, total: number): string {
  return `${Math.max(1, Math.trunc(index) + 1)}/${Math.max(1, Math.trunc(total))}`;
}

/** 归一交付物正文（空交付物给出明确占位，避免静默丢失报告） */
function deliverableBody(deliverable: string | undefined): string {
  const body = (deliverable ?? '').trim();
  return body || '（该步骤未返回文本交付物）';
}

/**
 * 构造步骤完成进度报告
 * @param input 步骤 id、位置与交付物
 * @returns 进度报告条目
 */
export function buildTaskStepProgressReport(input: {
  /** 步骤 id */
  stepId: string;
  /** 步骤在序列中的下标（0 基） */
  index: number;
  /** 步骤总数 */
  total: number;
  /** 该步交付物（子任务最终报告） */
  deliverable?: string;
}): TaskStepReport {
  /** 步骤位置 */
  const position = stepPosition(input.index, input.total);
  /** 消息正文 */
  const text = [
    `${REPORT_OPEN} kind="progress" step-id="${input.stepId}" step="${position}">`,
    `子任务步骤 ${position} 已完成。以下为该步交付物，供后续步骤与最终答复参考：`,
    '',
    deliverableBody(input.deliverable),
    '',
    '这是子代理步骤进度通知，不是新的用户请求；不要重复执行该步骤或重做其已完成的工作。',
    REPORT_CLOSE,
  ].join('\n');
  return { stepId: input.stepId, kind: 'progress', text };
}

/**
 * 构造步骤失败/受阻报告
 * @param input 步骤 id、位置与失败原因
 * @returns 失败报告条目
 */
export function buildTaskStepFailureReport(input: {
  /** 步骤 id */
  stepId: string;
  /** 步骤在序列中的下标（0 基） */
  index: number;
  /** 步骤总数 */
  total: number;
  /** 失败或受阻原因 */
  reason: string;
}): TaskStepReport {
  /** 步骤位置 */
  const position = stepPosition(input.index, input.total);
  /** 归一失败原因 */
  const reason = (input.reason ?? '').trim() || '步骤未完成';
  /** 消息正文 */
  const text = [
    `${REPORT_OPEN} kind="failure" step-id="${input.stepId}" step="${position}">`,
    `子任务步骤 ${position} 失败或受阻：${reason}`,
    '',
    '该步骤没有可用交付物，不要把它当作已完成步骤；请据此调整后续步骤或最终答复。',
    REPORT_CLOSE,
  ].join('\n');
  return { stepId: input.stepId, kind: 'failure', text };
}

/**
 * 单次运行内的报告去重：同一步骤只允许投递一次
 * @param sentStepIds 已投递步骤 id 集合（原地更新）
 * @param stepId 本次待投递的步骤 id
 * @returns 首次投递返回 true；重复投递返回 false
 */
export function claimTaskStepReport(sentStepIds: Set<string>, stepId: string): boolean {
  if (sentStepIds.has(stepId)) {
    return false;
  }
  sentStepIds.add(stepId);
  return true;
}
