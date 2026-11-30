/**
 * workflowActivationRegistry — 会话级工作流激活状态（内存单例）。
 *
 * 职责：
 *   1. 记录每个会话当前激活的工作流（**单激活约束**：同会话同时只有一个）
 *   2. 记录「首轮提示词是否已注入」，保证 activationPrompt 只注入一次
 *   3. 提供提示词段渲染入口，供系统提示词装配按会话读取
 *
 * 约束：状态只存内存（进程级），会话重启后需重新激活；工作流声明本身来自插件贡献。
 */
import { aiLogger } from '../../../../logger';
import type { WorkflowContribution } from './workflowContributionCore';
import {
  buildWorkflowTurnInjection,
  detectWorkflowConflict,
  renderWorkflowPromptBlock,
  WORKFLOW_PROMPT_BLOCK_NAME,
} from './workflowActivation';

/** 会话级激活记录 */
interface SessionWorkflowRecord {
  /** 工作流声明（激活时快照，避免后续插件变更导致同会话语义漂移） */
  workflow: WorkflowContribution;
  /** 当前阶段 */
  phase?: string;
  /** 当前变更名 */
  change?: string;
  /** 首轮提示词是否已注入 */
  activatedBefore: boolean;
}

/** 会话 id → 激活记录 */
const records = new Map<string, SessionWorkflowRecord>();

/**
 * 激活工作流（同会话切换到新工作流时覆盖旧记录）
 *
 * @param params 会话 id 与工作流声明
 * @returns 被替换掉的旧工作流 id（无冲突为 null）
 */
export function activateWorkflow(params: {
  /** 会话（线程）id */
  threadId: string;
  /** 工作流声明 */
  workflow: WorkflowContribution;
  /** 起始阶段（缺省取 phases 首项） */
  phase?: string;
  /** 变更名 */
  change?: string;
}): { replaced: string | null } {
  const threadId = params.threadId.trim();
  if (!threadId) {
    return { replaced: null };
  }
  const previousId = records.get(threadId)?.workflow.id ?? null;
  const conflict = detectWorkflowConflict(previousId, params.workflow.id);
  records.set(threadId, {
    workflow: params.workflow,
    ...(params.phase ? { phase: params.phase } : {}),
    ...(params.change ? { change: params.change } : {}),
    activatedBefore: false,
  });
  aiLogger.info(`[workflow] activate "${params.workflow.id}" for thread ${threadId}`);
  return { replaced: conflict };
}

/**
 * 退出工作流（清空会话激活记录）
 *
 * @param threadId 会话 id
 * @returns 是否存在被清除的记录
 */
export function deactivateWorkflow(threadId: string): boolean {
  return records.delete(threadId.trim());
}

/**
 * 更新激活工作流的阶段/变更
 *
 * @param params 会话 id 与可选新值
 * @returns 是否已更新（会话无激活工作流时 false）
 */
export function updateWorkflowState(params: {
  /** 会话 id */
  threadId: string;
  /** 新阶段 */
  phase?: string;
  /** 新变更名 */
  change?: string;
}): boolean {
  const record = records.get(params.threadId.trim());
  if (!record) {
    return false;
  }
  records.set(params.threadId.trim(), {
    ...record,
    ...(params.phase ? { phase: params.phase } : {}),
    ...(params.change ? { change: params.change } : {}),
  });
  return true;
}

/**
 * 读取会话当前激活的工作流声明
 *
 * @param threadId 会话 id
 * @returns 工作流声明；未激活时 null
 */
export function readActivatedWorkflow(threadId: string): WorkflowContribution | null {
  return records.get(threadId.trim())?.workflow ?? null;
}

/**
 * 渲染会话的工作流提示词段（并消费首轮标记）
 *
 * 首轮注入 activationPrompt 后立即标记已激活：同会话后续轮次只留状态行，
 * 避免首轮长文每轮重复占用预算。
 *
 * @param threadId 会话 id
 * @returns 段名与文本；无激活或无内容时 null
 */
export function readWorkflowPromptBlock(threadId: string): { name: string; text: string } | null {
  const key = threadId.trim();
  const record = records.get(key);
  if (!record) {
    return null;
  }
  const injection = buildWorkflowTurnInjection(record.workflow, {
    workflowId: record.workflow.id,
    ...(record.phase ? { phase: record.phase } : {}),
    ...(record.change ? { change: record.change } : {}),
    activatedBefore: record.activatedBefore,
  });
  const text = renderWorkflowPromptBlock(injection);
  if (injection.markActivated && !record.activatedBefore) {
    records.set(key, { ...record, activatedBefore: true });
  }
  return text ? { name: WORKFLOW_PROMPT_BLOCK_NAME, text } : null;
}

/**
 * 清空全部会话激活记录（运行时关闭或测试用）
 */
export function resetWorkflowActivations(): void {
  records.clear();
}
