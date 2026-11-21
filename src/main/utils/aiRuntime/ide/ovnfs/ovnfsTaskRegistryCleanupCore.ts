/**
 * OVNFS 多任务注册表清理
 *
 * 职责：按任务释放真实工作区、维护完成历史，并在全量清理时隔离
 * 单任务失败，避免一个异常阻断其余任务。
 */
import { cleanupOvnfsTaskWorkspace } from './ovnfsTaskWorkspaceCleanup';
import { describeError, normalizeTaskId, toTask, type RegistryContext } from './ovnfsTaskRegistrySupport';
import type {
  OvnfsTaskRegistryCleanupAllInput,
  OvnfsTaskRegistryCleanupAllResult,
  OvnfsTaskRegistryCleanupInput,
  OvnfsTaskRegistryReleaseInput,
  OvnfsTaskRegistryReleaseResult,
} from './ovnfsTaskRegistryTypes';

/**
 * 释放任务并清理工作区
 *
 * 清理失败时保留活跃条目，便于调用方重试。
 *
 * @param input 释放入参
 * @param context 运行上下文
 * @returns 释放结果
 */
export async function releaseTask(
  input: OvnfsTaskRegistryReleaseInput,
  context: RegistryContext,
): Promise<OvnfsTaskRegistryReleaseResult> {
  // 归一后的任务标识
  const taskId = normalizeTaskId(input.taskId);
  if (!taskId) {
    return { ok: false, taskId, reason: '任务标识不能为空' };
  }
  // 待释放的活跃任务
  const entry = context.storage.getActive(taskId);
  if (!entry) {
    return { ok: false, taskId, reason: `任务不存在或已释放：${taskId}` };
  }
  try {
    // 复用既有清理核心执行真实收尾
    const cleanup = await cleanupOvnfsTaskWorkspace({ handle: entry.handle, success: input.success });
    if (!cleanup.ok) {
      return { ok: false, taskId, cleanup, reason: cleanup.reason };
    }
    // 释放后写入完成历史的快照
    const snapshot = context.storage.moveToReleased({
      taskId,
      cleanupReason: cleanup.reason,
      timestamp: context.now(),
    });
    return {
      ok: true,
      taskId,
      ...(snapshot === undefined ? {} : { task: toTask(snapshot) }),
      cleanup,
      reason: cleanup.reason,
    };
  } catch (error) {
    return { ok: false, taskId, reason: `任务清理异常：${describeError(error)}` };
  }
}

/**
 * 清理单个任务
 *
 * @param input 清理入参
 * @param context 运行上下文
 * @returns 清理结果
 */
export async function cleanupOneTask(
  input: OvnfsTaskRegistryCleanupInput,
  context: RegistryContext,
): Promise<OvnfsTaskRegistryReleaseResult> {
  return releaseTask({ taskId: input.taskId, success: input.success ?? true }, context);
}

/**
 * 清理全部活跃任务
 *
 * 单个任务异常不影响后续任务，失败任务保留在活跃列表。
 *
 * @param input 全量清理入参
 * @param context 运行上下文
 * @returns 全量清理结果
 */
export async function cleanupAllTasks(
  input: OvnfsTaskRegistryCleanupAllInput | undefined,
  context: RegistryContext,
): Promise<OvnfsTaskRegistryCleanupAllResult> {
  // 任务成功标记，缺省视为成功
  const success = input?.success ?? true;
  // 当前活跃任务快照，避免清理过程中遍历到变化
  const active = context.storage.listActive();
  // 逐任务清理结果
  const results: OvnfsTaskRegistryReleaseResult[] = [];
  for (const entry of active) {
    try {
      results.push(await cleanupOneTask({ taskId: entry.taskId, success }, context));
    } catch (error) {
      results.push({
        ok: false,
        taskId: entry.taskId,
        reason: `任务清理异常：${describeError(error)}`,
      });
    }
  }
  // 成功清理数量
  const cleaned = results.filter((item) => item.ok).length;
  // 失败数量
  const failed = results.length - cleaned;
  return { ok: failed === 0, total: results.length, cleaned, failed, results };
}
