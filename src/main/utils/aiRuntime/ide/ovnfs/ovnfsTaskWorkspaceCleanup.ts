/**
 * OVNFS 任务工作区清理与状态
 *
 * 职责：按后端类型执行收尾（OVNFS 卸载虚拟挂载，worktree 交由适配器清理），
 * 并实时汇总任务工作区状态。清理异常统一收敛为失败结果。
 */
import { releaseOvnfsCheckout } from './taskRecord';
import type {
  OvnfsTaskWorkspaceCleanupInput,
  OvnfsTaskWorkspaceCleanupResult,
  OvnfsTaskWorkspaceHandle,
  OvnfsTaskWorkspaceStatus,
} from './ovnfsTaskWorkspaceTypes';

/**
 * 清理 OVNFS 后端
 *
 * 卸载虚拟挂载后释放隔离目录记录的检出，保证任务记录桥与清理同步。
 *
 * @param handle 工作区句柄
 * @returns 清理结果
 */
async function cleanupOvnfsBackend(handle: OvnfsTaskWorkspaceHandle): Promise<OvnfsTaskWorkspaceCleanupResult> {
  if (!handle.service || !handle.mountId) {
    return {
      ok: false,
      backend: 'ovnfs',
      mountCleared: false,
      worktreeCleaned: false,
      worktreeRetained: false,
      reason: '缺少 OVNFS 挂载上下文',
    };
  }
  const status = handle.service.unmount(handle.mountId);
  // info 任务记录桥：工作区根存在检出记录时一并释放
  let reason = status.reason;
  let released = false;
  let releaseFailed = false;
  try {
    released = await releaseOvnfsCheckout(handle.workspaceRoot);
  } catch (error) {
    releaseFailed = true;
    reason = `${reason}；释放检出记录失败：${error instanceof Error ? error.message : String(error)}`;
  }
  return {
    ok: status.ok && !releaseFailed,
    backend: 'ovnfs',
    mountCleared: status.ok && status.state === 'unmounted',
    worktreeCleaned: false,
    worktreeRetained: false,
    reason: released ? `${reason}；已释放记录的检出` : reason,
  };
}

/**
 * 清理工作树后端
 *
 * @param handle 工作区句柄
 * @param success 任务是否成功
 * @returns 清理结果
 */
async function cleanupWorktreeBackend(
  handle: OvnfsTaskWorkspaceHandle,
  success: boolean,
): Promise<OvnfsTaskWorkspaceCleanupResult> {
  if (!handle.worktree || !handle.worktreeDir) {
    return {
      ok: false,
      backend: 'worktree',
      mountCleared: false,
      worktreeCleaned: false,
      worktreeRetained: false,
      reason: '缺少工作树清理上下文',
    };
  }
  try {
    const result = await handle.worktree.cleanup({
      taskId: handle.taskId,
      dir: handle.worktreeDir,
      success,
    });
    return {
      ok: result.ok,
      backend: 'worktree',
      mountCleared: false,
      worktreeCleaned: result.ok && !result.retained,
      worktreeRetained: result.retained,
      reason: result.message,
    };
  } catch (error) {
    return {
      ok: false,
      backend: 'worktree',
      mountCleared: false,
      worktreeCleaned: false,
      worktreeRetained: true,
      reason: `工作树清理异常：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/**
 * 清理任务工作区
 *
 * OVNFS 卸载虚拟挂载，worktree 交由注入适配器收尾。
 *
 * @param input 清理入参
 * @returns 清理结果
 */
export async function cleanupOvnfsTaskWorkspace(
  input: OvnfsTaskWorkspaceCleanupInput,
): Promise<OvnfsTaskWorkspaceCleanupResult> {
  return input.handle.backend === 'ovnfs'
    ? cleanupOvnfsBackend(input.handle)
    : cleanupWorktreeBackend(input.handle, input.success);
}

/**
 * 查询任务工作区状态
 *
 * OVNFS 后端实时读取挂载状态，worktree 后端直接回显目录信息。
 *
 * @param handle 工作区句柄
 * @returns 任务工作区状态
 */
export function getOvnfsTaskWorkspaceStatus(
  handle: OvnfsTaskWorkspaceHandle,
): OvnfsTaskWorkspaceStatus {
  const base: OvnfsTaskWorkspaceStatus = {
    taskId: handle.taskId,
    backend: handle.backend,
    workspaceRoot: handle.workspaceRoot,
    ...(handle.virtualRoot === undefined ? {} : { virtualRoot: handle.virtualRoot }),
    ...(handle.mountId === undefined ? {} : { mountId: handle.mountId }),
    ...(handle.worktreeDir === undefined ? {} : { worktreeDir: handle.worktreeDir }),
    mounted: false,
  };
  if (handle.backend !== 'ovnfs' || !handle.service) {
    return base;
  }
  const mount = handle.service.status();
  return { ...base, mountState: mount.state, mounted: mount.state === 'mounted' };
}
