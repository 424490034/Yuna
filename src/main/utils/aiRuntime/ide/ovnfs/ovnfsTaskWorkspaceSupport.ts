/**
 * OVNFS 任务工作区支撑函数
 *
 * 职责：封装后端选择字段、默认工作树适配器、任务策略与失败结果等
 * 多个后端共享的纯逻辑，避免准备与清理模块重复。
 */
import path from 'node:path';
import { createGitWorktreeBackend } from '../worktree/gitBackend';
import { createGitWorktreeRunner } from '../worktree/gitWorktreeIsolation';
import { resolveWorktreeBaseDir } from '../worktree/worktreeCleanup';
import {
  normalizeOvnfsPolicy,
  type OvnfsIsolationBackend,
  type OvnfsIsolationReason,
  type OvnfsPolicy,
} from './ovnfsPolicyCore';
import type { OvnfsWorkspaceBackendSelection } from './ovnfsWorkspaceBackendCore';
import type {
  OvnfsTaskWorkspaceErrorCode,
  OvnfsTaskWorkspaceFallbackReason,
  OvnfsTaskWorkspacePrepareInput,
  OvnfsTaskWorkspacePrepareResult,
  OvnfsTaskWorktreeAdapter,
} from './ovnfsTaskWorkspaceTypes';

/** 后端选择附加字段 */
export interface SelectionFields {
  /** 选中的后端 */
  backend: OvnfsIsolationBackend;
  /** 后端选择原因 */
  selectionReason: OvnfsIsolationReason;
  /** 是否为显式回退 */
  fallback: boolean;
  /** 显式回退原因 */
  fallbackReason?: OvnfsTaskWorkspaceFallbackReason;
}

/**
 * 由后端选择结果构建附加字段
 *
 * @param selection 后端选择结果
 * @returns 后端与回退字段
 */
export function buildSelectionFields(selection: OvnfsWorkspaceBackendSelection): SelectionFields {
  return {
    backend: selection.backend,
    selectionReason: selection.reason,
    fallback: selection.fallback,
    ...(selection.fallback ? { fallbackReason: 'ovnfs_unavailable' as const } : {}),
  };
}

/**
 * 创建默认工作树适配器
 *
 * 使用既有 git worktree 运行器完成真实创建与清理，调用方未注入时启用。
 *
 * @param mainRoot 主工作区根
 * @returns 工作树适配器
 */
export function createDefaultWorktreeAdapter(mainRoot: string): OvnfsTaskWorktreeAdapter {
  // 任务隔离目录与后端保持一致，收尾由同一后端执行
  const baseDir = resolveWorktreeBaseDir(mainRoot);
  const backend = createGitWorktreeBackend({ baseDir });
  const runner = createGitWorktreeRunner({ mainRoot, baseDir, backend });
  return {
    prepare: (request) => runner.prepare(request.taskId),
    cleanup: (request) =>
      runner.finalize({ dir: request.dir, taskId: request.taskId, success: request.success }),
  };
}

/**
 * 构建任务 OVNFS 策略
 *
 * 未显式提供允许根时默认绑定主工作区根，保证授权范围与挂载根一致。
 *
 * @param input 准备入参
 * @returns 归一后的策略
 */
export function buildTaskPolicy(input: OvnfsTaskWorkspacePrepareInput): OvnfsPolicy {
  const hasAllowedRoots = input.policy?.allowedRoots !== undefined;
  return normalizeOvnfsPolicy({
    ...(input.policy ?? {}),
    ...(hasAllowedRoots ? {} : { allowedRoots: [path.resolve(input.mainRoot)] }),
  });
}

/**
 * 清洗任务标识为挂载标识片段
 *
 * @param taskId 原始任务标识
 * @returns 可安全拼接的片段
 */
export function sanitizeTaskId(taskId: string): string {
  const sanitized = taskId.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return sanitized || 'task';
}

/**
 * 构建准备失败结果
 *
 * @param code 稳定失败码
 * @param reason 可读原因
 * @param selection 后端选择结果
 * @returns 准备失败结果
 */
export function createPrepareFailure(
  code: OvnfsTaskWorkspaceErrorCode,
  reason: string,
  selection: OvnfsWorkspaceBackendSelection,
): OvnfsTaskWorkspacePrepareResult {
  return { ok: false, code, reason, ...buildSelectionFields(selection) };
}
