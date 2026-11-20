/**
 * OVNFS 多任务工作区注册表
 *
 * 职责：在内存中登记并发任务工作区，注入任务标识调用真实准备与清理，
 * 保证重复拒绝、数量上限、所有者元数据与清理失败隔离。
 */
import { cleanupAllTasks, cleanupOneTask, releaseTask } from './ovnfsTaskRegistryCleanupCore';
import { createOvnfsTaskRegistryStorage } from './ovnfsTaskRegistryStorageCore';
import {
  createEntry,
  DEFAULT_MAX_HISTORY,
  DEFAULT_MAX_TASKS,
  describeError,
  normalizeCount,
  normalizeTaskId,
  toTask,
  type RegistryContext,
} from './ovnfsTaskRegistrySupport';
import { getOvnfsTaskWorkspaceStatus } from './ovnfsTaskWorkspaceCleanup';
import { prepareOvnfsTaskWorkspace } from './ovnfsTaskWorkspaceCore';
import type {
  OvnfsTaskRegistry,
  OvnfsTaskRegistryAcquireInput,
  OvnfsTaskRegistryAcquireResult,
  OvnfsTaskRegistryListOptions,
  OvnfsTaskRegistryListResult,
  OvnfsTaskRegistryOptions,
  OvnfsTaskRegistryRegisterInput,
  OvnfsTaskRegistryStatusResult,
} from './ovnfsTaskRegistryTypes';

/**
 * 获取并注册任务工作区
 *
 * 先预留槽位再准备，确保并发同名任务仅一次成功。
 *
 * @param input 获取入参
 * @param context 运行上下文
 * @returns 获取结果
 */
async function acquireTask(
  input: OvnfsTaskRegistryAcquireInput,
  context: RegistryContext,
): Promise<OvnfsTaskRegistryAcquireResult> {
  // 归一后的任务标识
  const taskId = normalizeTaskId(input.taskId);
  if (!taskId) {
    return { ok: false, code: 'invalid_task', reason: '任务标识不能为空' };
  }
  // 槽位预留结果
  const reservation = context.storage.reserve(taskId);
  if (!reservation.ok) {
    return { ok: false, code: reservation.code, reason: reservation.reason };
  }
  try {
    // 真实准备工作区，任务标识由注册表统一注入
    const prepared = await prepareOvnfsTaskWorkspace({ ...input.prepare, taskId });
    if (!prepared.ok) {
      context.storage.cancel(taskId);
      return { ok: false, code: 'prepare_failed', reason: prepared.reason, prepared };
    }
    // 注册成功后的任务条目
    const entry = createEntry({
      taskId,
      owner: input.owner,
      handle: prepared.handle,
      now: context.now(),
    });
    context.storage.commit(entry);
    return { ok: true, entry, prepared };
  } catch (error) {
    context.storage.cancel(taskId);
    return {
      ok: false,
      code: 'prepare_failed',
      reason: `准备任务工作区异常：${describeError(error)}`,
    };
  }
}

/**
 * 直接注册已准备句柄
 *
 * @param input 注册入参
 * @param context 运行上下文
 * @returns 注册结果
 */
function registerTask(
  input: OvnfsTaskRegistryRegisterInput,
  context: RegistryContext,
): OvnfsTaskRegistryAcquireResult {
  // 归一后的任务标识
  const taskId = normalizeTaskId(input.taskId);
  if (!taskId) {
    return { ok: false, code: 'invalid_task', reason: '任务标识不能为空' };
  }
  if (normalizeTaskId(input.handle.taskId) !== taskId) {
    return { ok: false, code: 'invalid_task', reason: '任务标识与句柄不一致' };
  }
  // 槽位预留结果
  const reservation = context.storage.reserve(taskId);
  if (!reservation.ok) {
    return { ok: false, code: reservation.code, reason: reservation.reason };
  }
  // 注册成功后的任务条目
  const entry = createEntry({
    taskId,
    owner: input.owner,
    handle: input.handle,
    now: context.now(),
  });
  context.storage.commit(entry);
  return { ok: true, entry };
}

/**
 * 查询任务状态
 *
 * @param taskId 任务标识
 * @param context 运行上下文
 * @returns 任务状态结果
 */
function statusTask(taskId: string, context: RegistryContext): OvnfsTaskRegistryStatusResult {
  // 归一后的任务标识
  const normalized = normalizeTaskId(taskId);
  // 待查询的活跃任务
  const entry = context.storage.getActive(normalized);
  if (!entry) {
    return { ok: false, taskId: normalized, reason: `任务不存在或已释放：${normalized}` };
  }
  return {
    ok: true,
    task: toTask(entry),
    workspace: getOvnfsTaskWorkspaceStatus(entry.handle),
  };
}

/**
 * 列出注册表任务
 *
 * @param options 列表选项
 * @param context 运行上下文
 * @returns 活跃任务与可选完成历史
 */
function listTasks(
  options: OvnfsTaskRegistryListOptions | undefined,
  context: RegistryContext,
): OvnfsTaskRegistryListResult {
  return {
    active: context.storage.listActive().map(toTask),
    released: options?.includeReleased ? context.storage.listReleased().map(toTask) : [],
  };
}

/**
 * 创建多任务工作区注册表
 *
 * @param options 创建选项
 * @returns 注册表实例
 */
export function createOvnfsTaskRegistry(options: OvnfsTaskRegistryOptions = {}): OvnfsTaskRegistry {
  // 最大并发任务数，至少为 1
  const maxTasks = Math.max(1, normalizeCount(options.maxTasks, DEFAULT_MAX_TASKS));
  // 完成历史上限，允许为 0
  const maxHistory = normalizeCount(options.maxHistory, DEFAULT_MAX_HISTORY);
  // 时间源
  const now = options.now ?? Date.now;
  // 内存存储
  const storage = createOvnfsTaskRegistryStorage({ maxTasks, maxHistory });
  // 运行上下文
  const context: RegistryContext = { storage, now };
  return {
    acquire: (input) => acquireTask(input, context),
    register: (input) => registerTask(input, context),
    release: (input) => releaseTask(input, context),
    status: (taskId) => statusTask(taskId, context),
    list: (listOptions) => listTasks(listOptions, context),
    cleanupOne: (input) => cleanupOneTask(input, context),
    cleanupAll: (input) => cleanupAllTasks(input, context),
  };
}
