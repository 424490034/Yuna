/**
 * planHandoffCore — 计划交接包纯核心。
 *
 * 把计划当前状态、摘要、待办与校验信息打包成可跨会话传递的交接物；
 * 未批准的计划在交接文本中显式标注，接手方不得直接进入执行态。
 */

import type { PlanPhase, PlanState } from './planStateCore';

/** 交接待办项 */
export interface PlanHandoffTodo {
  /** 待办 id */
  id?: string;
  /** 待办内容 */
  content: string;
  /** 待办状态 */
  status?: 'pending' | 'completed';
}

/** 交接校验信息 */
export interface PlanHandoffVerification {
  /** 校验清单 */
  checklist: string[];
  /** 补充说明 */
  notes?: string;
}

/** 交接包 */
export interface PlanHandoffPackage {
  /** 计划 id */
  planId: string;
  /** 计划阶段 */
  phase: PlanPhase;
  /** 计划摘要 */
  summary: string;
  /** 待办清单 */
  todos: PlanHandoffTodo[];
  /** 校验信息 */
  verification: PlanHandoffVerification;
  /** 是否已批准 */
  approved: boolean;
  /** 批准主体 */
  approvedBy?: string;
  /** 交接目标会话 */
  targetSessionId?: string;
  /** 交接生成时间 */
  createdAt: number;
  /** 文本形态（可直接注入提示词） */
  text: string;
}

/** 交接参数 */
export interface PlanHandoffOptions {
  /** 计划摘要 */
  summary?: string;
  /** 待办清单 */
  todos?: PlanHandoffTodo[];
  /** 校验信息 */
  verification?: PlanHandoffVerification;
  /** 交接目标会话 */
  targetSessionId?: string;
  /** 交接生成时间 */
  now?: number;
}

/** 阶段是否属于已批准族 */
function isApprovedPhase(phase: PlanPhase): boolean {
  return phase === 'approved' || phase === 'executing' || phase === 'completed';
}

/** 渲染待办清单文本 */
function renderTodos(todos: readonly PlanHandoffTodo[]): string {
  if (todos.length === 0) {
    return '（无待办）';
  }
  return todos
    .map((todo) => `- [${todo.status === 'completed' ? 'x' : ' '}] ${todo.content}`)
    .join('\n');
}

/** 渲染校验信息文本 */
function renderVerification(verification: PlanHandoffVerification): string {
  const lines: string[] = [];
  if (verification.checklist.length > 0) {
    lines.push(verification.checklist.map((item) => `- [ ] ${item}`).join('\n'));
  }
  if (verification.notes) {
    lines.push(`- 备注：${verification.notes}`);
  }
  return lines.length > 0 ? lines.join('\n') : '（无校验项）';
}

/** 渲染交接包文本 */
function renderHandoffText(params: {
  planId: string;
  phase: PlanPhase;
  approved: boolean;
  approvedBy?: string;
  targetSessionId?: string;
  createdAt: number;
  summary: string;
  todos: readonly PlanHandoffTodo[];
  verification: PlanHandoffVerification;
}): string {
  const approvalLine = params.approved
    ? `已批准（批准人：${params.approvedBy ?? '未记录'}）`
    : '未批准（接手方不得直接进入执行态）';
  const targetLine = params.targetSessionId ? `- 目标会话：${params.targetSessionId}\n` : '';
  return [
    `## 计划交接 · ${params.planId}`,
    `- 阶段：${params.phase}`,
    `- 批准状态：${approvalLine}`,
    `${targetLine}- 生成时间：${new Date(params.createdAt).toISOString()}`,
    '',
    '### 摘要',
    params.summary || '（无摘要）',
    '',
    '### 待办',
    renderTodos(params.todos),
    '',
    '### 校验',
    renderVerification(params.verification),
  ].join('\n');
}

/** 构建计划交接包：字段完整，未批准计划带未批准标注 */
export function buildPlanHandoff(
  state: PlanState,
  options: PlanHandoffOptions = {},
): PlanHandoffPackage {
  const approved = isApprovedPhase(state.phase);
  const todos = options.todos ? [...options.todos] : [];
  const verification: PlanHandoffVerification = {
    checklist: options.verification?.checklist ? [...options.verification.checklist] : [],
    ...(options.verification?.notes ? { notes: options.verification.notes } : {}),
  };
  const summary = options.summary ?? '';
  const createdAt = options.now ?? Date.now();
  const text = renderHandoffText({
    planId: state.planId,
    phase: state.phase,
    approved,
    approvedBy: state.approvedBy,
    targetSessionId: options.targetSessionId,
    createdAt,
    summary,
    todos,
    verification,
  });
  return {
    planId: state.planId,
    phase: state.phase,
    summary,
    todos,
    verification,
    approved,
    approvedBy: state.approvedBy,
    targetSessionId: options.targetSessionId,
    createdAt,
    text,
  };
}
