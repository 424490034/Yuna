/**
 * workflowActivation — 工作流激活的轮次上下文组装（纯核心，无 IO）。
 *
 * 作用：把「已激活工作流 + 当前阶段」翻译成两样东西：
 *   1. 首轮一次性注入的 activationPrompt（后续轮次不再重复，避免每轮膨胀）
 *   2. 每轮稳定注入的状态行（字节稳定：同输入必得同输出，保前缀缓存）
 *
 * 口径（承接设计 D7 / 结论 12）：
 *   - 单激活：同一会话同时只能有一个工作流处于激活态
 *   - 首轮判定看会话内是否已注入过该工作流（由调用方给出）
 *   - 状态行模板渲染失败（无 statusInjection）时不注入状态行，零噪声
 */
import type { WorkflowContribution } from './workflowContributionCore';
import { renderStatusLine } from './workflowContributionCore';

/** 工作流激活状态（会话级） */
export interface WorkflowActivationState {
  /** 激活的工作流 id */
  workflowId: string;
  /** 当前阶段（缺省取 phases 首项） */
  phase?: string;
  /** 当前变更名（idea 等工作流的 change 标识） */
  change?: string;
  /** 本轮之前是否已注入过首轮提示词 */
  activatedBefore: boolean;
}

/** 轮次注入计划 */
export interface WorkflowTurnInjection {
  /** 首轮提示词（null 表示本轮不注入） */
  activationPrompt: string | null;
  /** 状态行（null 表示无） */
  statusLine: string | null;
  /** 本轮是否应标记为「已注入过首轮」 */
  markActivated: boolean;
}

/**
 * 归一阶段（非法或缺失时回落 phases 首项）
 *
 * @param workflow 工作流声明
 * @param phase 请求阶段
 * @returns 生效阶段
 */
export function resolveWorkflowPhase(
  workflow: WorkflowContribution,
  phase: string | undefined,
): string | null {
  const trimmed = typeof phase === 'string' ? phase.trim() : '';
  if (trimmed && workflow.phases.includes(trimmed)) {
    return trimmed;
  }
  return workflow.phases[0] ?? null;
}

/**
 * 组装单轮注入计划
 *
 * @param workflow 激活的工作流
 * @param state 激活状态
 * @returns 注入计划
 */
export function buildWorkflowTurnInjection(
  workflow: WorkflowContribution,
  state: WorkflowActivationState,
): WorkflowTurnInjection {
  const activated = state.activatedBefore;
  const phase = resolveWorkflowPhase(workflow, state.phase) ?? '';
  // info 首轮：注入 activationPrompt 并标记已激活；之后只保留状态行
  const activationPrompt = !activated && workflow.activationPrompt ? workflow.activationPrompt : null;
  const statusLine = workflow.statusInjection
    ? renderStatusLine(workflow.statusInjection.template, {
        id: workflow.id,
        trigger: workflow.trigger,
        phase,
        change: state.change ?? '',
      })
    : null;
  return {
    activationPrompt,
    statusLine: statusLine && statusLine.length > 0 ? statusLine : null,
    markActivated: !activated,
  };
}

/** 工作流上下文注入段名（提示词装配用，固定顺序保字节稳定） */
export const WORKFLOW_PROMPT_BLOCK_NAME = 'workflow';

/**
 * 把注入计划渲染为提示词段文本（null 表示不注入）
 *
 * @param injection 注入计划
 * @returns 段文本
 */
export function renderWorkflowPromptBlock(injection: WorkflowTurnInjection): string | null {
  const parts: string[] = [];
  if (injection.activationPrompt) {
    parts.push(injection.activationPrompt);
  }
  if (injection.statusLine) {
    parts.push(`当前工作流状态：${injection.statusLine}`);
  }
  if (parts.length === 0) {
    return null;
  }
  return parts.join('\n\n');
}

/**
 * 判断会话内是否存在冲突的第二个激活工作流（单激活约束）
 *
 * @param current 当前激活 id（null 表示无）
 * @param next 期望激活 id
 * @returns 冲突时返回需先退出的一方；无冲突 null
 */
export function detectWorkflowConflict(current: string | null, next: string): string | null {
  if (!current || current === next) {
    return null;
  }
  return current;
}
