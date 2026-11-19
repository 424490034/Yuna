/**
 * OVNFS 任务工作区编排核心
 *
 * 职责：按策略在 worktree 与 OVNFS 之间显式选择后端，驱动真实准备、列表
 * 与清理，并对外暴露统一入口。缺省策略保持 worktree；OVNFS 不可用时
 * 显式回退，不做静默切换。
 */
import path from 'node:path';
import { selectOvnfsWorkspaceBackend } from './ovnfsWorkspaceBackendCore';
import { prepareOvnfsBackend, prepareWorktreeBackend } from './ovnfsTaskWorkspacePrepare';
import { createPrepareFailure } from './ovnfsTaskWorkspaceSupport';
import type {
  OvnfsTaskWorkspacePrepareInput,
  OvnfsTaskWorkspacePrepareResult,
} from './ovnfsTaskWorkspaceTypes';

export {
  cleanupOvnfsTaskWorkspace,
  getOvnfsTaskWorkspaceStatus,
} from './ovnfsTaskWorkspaceCleanup';

export type {
  OvnfsTaskWorkspaceCleanupInput,
  OvnfsTaskWorkspaceCleanupResult,
  OvnfsTaskWorkspaceErrorCode,
  OvnfsTaskWorkspaceFallbackReason,
  OvnfsTaskWorkspaceHandle,
  OvnfsTaskWorkspaceListOptions,
  OvnfsTaskWorkspacePrepareFailure,
  OvnfsTaskWorkspacePrepareInput,
  OvnfsTaskWorkspacePrepareResult,
  OvnfsTaskWorkspacePrepareSuccess,
  OvnfsTaskWorkspaceStatus,
  OvnfsTaskWorktreeAdapter,
  OvnfsTaskWorktreeCleanupRequest,
  OvnfsTaskWorktreePrepareRequest,
} from './ovnfsTaskWorkspaceTypes';

/**
 * 准备任务工作区
 *
 * 缺省策略使用 worktree；仅显式启用且 OVNFS 可用时选择 OVNFS。
 *
 * @param input 准备入参
 * @returns 准备结果
 */
export async function prepareOvnfsTaskWorkspace(
  input: OvnfsTaskWorkspacePrepareInput,
): Promise<OvnfsTaskWorkspacePrepareResult> {
  const taskId = input.taskId.trim();
  const selection = selectOvnfsWorkspaceBackend({
    policy: input.policy,
    ovnfsAvailable: input.ovnfsAvailable,
    worktreeAvailable: input.worktreeAvailable,
  });
  if (!taskId) {
    return createPrepareFailure('invalid_task', '任务标识不能为空', selection);
  }
  if (!path.isAbsolute(input.mainRoot.trim())) {
    return createPrepareFailure('invalid_task', '主工作区根必须是绝对路径', selection);
  }
  if (!selection.ok) {
    return createPrepareFailure('no_backend', selection.message, selection);
  }
  return selection.backend === 'ovnfs'
    ? prepareOvnfsBackend(input, taskId, selection)
    : prepareWorktreeBackend(input, taskId, selection);
}
