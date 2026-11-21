/**
 * OVNFS 任务工作区后端准备
 *
 * 职责：在已选定后端后执行真实准备，OVNFS 挂载并列表，worktree 通过
 * 注入适配器创建并列表；两者都解析出统一的工作区根与句柄。
 */
import path from 'node:path';
import type { OvnfsWorkspaceBackendSelection } from './ovnfsWorkspaceBackendCore';
import { createOvnfsWorkspaceService } from './ovnfsWorkspaceServiceCore';
import type { OvnfsWorkspaceService } from './ovnfsWorkspaceServiceTypes';
import { walkOvnfsWorkspace } from './ovnfsWorkspaceWalkCore';
import {
  buildSelectionFields,
  buildTaskPolicy,
  createDefaultWorktreeAdapter,
  createPrepareFailure,
  sanitizeTaskId,
} from './ovnfsTaskWorkspaceSupport';
import type {
  OvnfsTaskWorkspaceHandle,
  OvnfsTaskWorkspacePrepareInput,
  OvnfsTaskWorkspacePrepareResult,
} from './ovnfsTaskWorkspaceTypes';

/**
 * 准备 OVNFS 后端工作区
 *
 * 挂载成功后立即有界列表；列表失败时回收挂载，避免泄漏。
 *
 * @param input 准备入参
 * @param taskId 归一后的任务标识
 * @param selection 后端选择结果
 * @returns 准备结果
 */
export async function prepareOvnfsBackend(
  input: OvnfsTaskWorkspacePrepareInput,
  taskId: string,
  selection: OvnfsWorkspaceBackendSelection,
): Promise<OvnfsTaskWorkspacePrepareResult> {
  const service: OvnfsWorkspaceService = input.service ?? createOvnfsWorkspaceService();
  const workspaceRoot = path.resolve(input.mainRoot);
  const mountId = input.mountId?.trim() || `task-${sanitizeTaskId(taskId)}`;
  const virtualRoot = input.virtualRoot?.trim() || '/workspace';
  const mounted = service.mount({
    mountId,
    workspaceRoot,
    virtualRoot,
    policy: buildTaskPolicy(input),
  });
  if (!mounted.ok) {
    return createPrepareFailure('mount_failed', mounted.reason, selection);
  }
  const listed = await service.list(input.list);
  if (!listed.ok) {
    service.unmount(mountId);
    return createPrepareFailure('list_failed', listed.reason, selection);
  }
  const handle: OvnfsTaskWorkspaceHandle = {
    taskId,
    backend: 'ovnfs',
    workspaceRoot,
    virtualRoot: mounted.virtualRoot ?? virtualRoot,
    mountId,
    service,
  };
  return {
    ok: true,
    handle,
    ...buildSelectionFields(selection),
    entries: listed.entries,
    truncated: listed.truncated,
    ...(listed.truncatedBy === undefined ? {} : { truncatedBy: listed.truncatedBy }),
    totalBytes: listed.totalBytes,
    skipped: listed.skipped,
    message: `OVNFS 工作区已挂载：${handle.virtualRoot}`,
  };
}

/**
 * 准备工作树后端工作区
 *
 * 通过注入适配器创建或复用工作树，随后有界列出真实目录。
 *
 * @param input 准备入参
 * @param taskId 归一后的任务标识
 * @param selection 后端选择结果
 * @returns 准备结果
 */
export async function prepareWorktreeBackend(
  input: OvnfsTaskWorkspacePrepareInput,
  taskId: string,
  selection: OvnfsWorkspaceBackendSelection,
): Promise<OvnfsTaskWorkspacePrepareResult> {
  const mainRoot = path.resolve(input.mainRoot);
  const worktree = input.worktree ?? createDefaultWorktreeAdapter(mainRoot);
  const prepared = await worktree.prepare({ taskId, mainRoot });
  if (!prepared.ok || !prepared.dir) {
    return createPrepareFailure(
      'worktree_prepare_failed',
      prepared.reason ?? '工作树准备失败',
      selection,
    );
  }
  const workspaceRoot = path.resolve(prepared.dir);
  const walk = await walkOvnfsWorkspace({
    root: workspaceRoot,
    ignore: input.list?.ignore,
    maxDepth: input.list?.maxDepth,
    maxEntries: input.list?.maxEntries,
    maxBytes: input.list?.maxBytes,
    includeHidden: input.list?.includeHidden,
    followSymlinks: input.list?.followSymlinks,
  });
  const handle: OvnfsTaskWorkspaceHandle = {
    taskId,
    backend: 'worktree',
    workspaceRoot,
    worktreeDir: workspaceRoot,
    worktree,
  };
  return {
    ok: true,
    handle,
    ...buildSelectionFields(selection),
    entries: walk.entries,
    truncated: walk.truncated,
    ...(walk.truncatedBy === undefined ? {} : { truncatedBy: walk.truncatedBy }),
    totalBytes: walk.totalBytes,
    skipped: walk.skipped,
    message: `已准备工作树工作区：${workspaceRoot}`,
  };
}
