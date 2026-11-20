/**
 * OVNFS 宿主门面任务生命周期
 *
 * 职责：实现准备、状态、任务列表、释放、全量清理与后端状态，
 * 把任务注册表与后端选择结果转换为宿主可消费的形状。
 */
import { normalizeOvnfsPolicy } from './ovnfsPolicyCore';
import type {
  OvnfsTaskRegistryCleanupAllInput,
  OvnfsTaskRegistryCleanupAllResult,
  OvnfsTaskRegistryListResult,
  OvnfsTaskRegistryPrepareInput,
  OvnfsTaskRegistryReleaseInput,
  OvnfsTaskRegistryReleaseResult,
  OvnfsTaskRegistryStatusResult,
} from './ovnfsTaskRegistryTypes';
import { selectOvnfsWorkspaceBackend } from './ovnfsWorkspaceBackendCore';
import type { OvnfsTaskServiceReserveResult } from './ovnfsTaskServiceCore';
import {
  buildPrepareFailure,
  buildPrepareSuccess,
  buildTaskServiceFailure,
  type OvnfsFacadeContext,
} from './ovnfsServiceFacadeSupport';
import type {
  OvnfsFacadeBackendStatus,
  OvnfsFacadeBackendStatusInput,
  OvnfsFacadePrepareInput,
  OvnfsFacadePrepareResult,
  OvnfsFacadeTaskListInput,
} from './ovnfsServiceFacadeTypes';

/**
 * 准备并注册任务工作区
 *
 * @param input 准备入参
 * @param context 门面运行上下文
 * @returns 门面准备结果
 */
export async function prepareFacadeTask(
  input: OvnfsFacadePrepareInput,
  context: OvnfsFacadeContext,
): Promise<OvnfsFacadePrepareResult> {
  // 所有者元数据
  const owner = input.owner ?? { id: input.taskId.trim() };
  // 后端选择结果，用于判断是否需要预留 OVNFS 服务
  const selection = selectOvnfsWorkspaceBackend({
    policy: input.policy,
    ovnfsAvailable: input.ovnfsAvailable,
    worktreeAvailable: input.worktreeAvailable,
  });
  // 任务级 OVNFS 服务预留结果
  let reservation: OvnfsTaskServiceReserveResult | undefined;
  if (selection.ok && selection.backend === 'ovnfs') {
    reservation = context.taskServices.reserve({
      taskId: input.taskId,
      preferred: input.service,
    });
    if (!reservation.ok) {
      return buildTaskServiceFailure(reservation.code, reservation.reason, selection);
    }
  }
  // 注册表准备入参
  const prepare: OvnfsTaskRegistryPrepareInput = {
    mainRoot: input.mainRoot,
    policy: input.policy,
    ovnfsAvailable: input.ovnfsAvailable,
    worktreeAvailable: input.worktreeAvailable,
    worktree: input.worktree,
    service: reservation?.ok ? reservation.service : input.service,
    virtualRoot: input.virtualRoot,
    mountId: input.mountId,
    list: input.list,
  };
  // 注册表获取结果
  const result = await context.registry.acquire({ taskId: input.taskId, owner, prepare });
  if (!result.ok) {
    if (reservation !== undefined) context.taskServices.cancel(input.taskId);
    return buildPrepareFailure(result);
  }
  if (reservation !== undefined) context.taskServices.commit(result.entry.taskId);
  context.handles.set(result.entry.taskId, result.entry.handle);
  return buildPrepareSuccess(result.entry, result.prepared);
}

/**
 * 查询任务状态
 *
 * @param taskId 任务标识
 * @param context 门面运行上下文
 * @returns 门面状态结果
 */
export function statusFacadeTask(
  taskId: string,
  context: OvnfsFacadeContext,
): OvnfsTaskRegistryStatusResult {
  return context.registry.status(taskId);
}

/**
 * 列出任务注册表
 *
 * @param options 任务列表选项
 * @param context 门面运行上下文
 * @returns 任务注册表视图
 */
export function listFacadeTasks(
  options: OvnfsFacadeTaskListInput | undefined,
  context: OvnfsFacadeContext,
): OvnfsTaskRegistryListResult {
  return context.registry.list({ includeReleased: options?.includeReleased === true });
}

/**
 * 释放任务并清理工作区
 *
 * @param input 释放入参
 * @param context 门面运行上下文
 * @returns 注册表释放结果
 */
export async function releaseFacadeTask(
  input: OvnfsTaskRegistryReleaseInput,
  context: OvnfsFacadeContext,
): Promise<OvnfsTaskRegistryReleaseResult> {
  // 归一后的任务标识
  const taskId = input.taskId.trim();
  // 注册表释放结果
  const result = await context.registry.release({ ...input, taskId });
  if (result.ok) {
    context.handles.delete(taskId);
    context.taskServices.release(taskId);
  }
  return result;
}

/**
 * 清理全部活跃任务
 *
 * @param input 全量清理入参
 * @param context 门面运行上下文
 * @returns 注册表全量清理结果
 */
export async function cleanupAllFacadeTasks(
  input: OvnfsTaskRegistryCleanupAllInput | undefined,
  context: OvnfsFacadeContext,
): Promise<OvnfsTaskRegistryCleanupAllResult> {
  // 注册表全量清理结果
  const result = await context.registry.cleanupAll(input);
  for (const item of result.results) {
    if (item.ok) {
      context.handles.delete(item.taskId);
      context.taskServices.release(item.taskId);
    }
  }
  return result;
}

/**
 * 查询后端选择与任务统计
 *
 * @param input 后端状态入参
 * @param context 门面运行上下文
 * @returns 门面后端状态
 */
export function readFacadeBackendStatus(
  input: OvnfsFacadeBackendStatusInput | undefined,
  context: OvnfsFacadeContext,
): OvnfsFacadeBackendStatus {
  // 后端选择结果
  const selection = selectOvnfsWorkspaceBackend({
    policy: input?.policy,
    ovnfsAvailable: input?.ovnfsAvailable,
    worktreeAvailable: input?.worktreeAvailable,
  });
  // 归一后的 OVNFS 策略
  const policy = normalizeOvnfsPolicy(input?.policy);
  // 注册表快照
  const snapshot = context.registry.list({ includeReleased: true });
  return {
    ok: selection.ok,
    backend: selection.backend,
    reason: selection.reason,
    fallback: selection.fallback,
    message: selection.message,
    ovnfsEnabled: policy.enabled,
    maxOvnfsTasks: context.taskServices.limit(),
    activeTasks: snapshot.active.length,
    releasedTasks: snapshot.released.length,
    worktreeTasks: snapshot.active.filter((task) => task.backend === 'worktree').length,
    ovnfsTasks: snapshot.active.filter((task) => task.backend === 'ovnfs').length,
  };
}
