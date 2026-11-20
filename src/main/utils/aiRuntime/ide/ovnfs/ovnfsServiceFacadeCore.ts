/**
 * OVNFS 宿主门面核心入口
 *
 * 职责：组装任务注册表、工作区句柄映射与操作实现，对外暴露
 * 准备、状态、列表、读写、释放、全量清理与后端状态。
 */
import { createOvnfsTaskRegistry } from './ovnfsTaskRegistryCore';
import { createOvnfsTaskServiceCore } from './ovnfsTaskServiceCore';
import {
  createFacadeList,
  readFacadeTask,
  writeFacadeTask,
} from './ovnfsServiceFacadeFileOps';
import {
  cleanupAllFacadeTasks,
  prepareFacadeTask,
  readFacadeBackendStatus,
  releaseFacadeTask,
  statusFacadeTask,
} from './ovnfsServiceFacadeTaskLifecycle';
import type { OvnfsFacadeContext } from './ovnfsServiceFacadeSupport';
import type {
  OvnfsServiceFacade,
  OvnfsServiceFacadeOptions,
} from './ovnfsServiceFacadeTypes';
import type { OvnfsTaskWorkspaceHandle } from './ovnfsTaskWorkspaceTypes';

export type {
  OvnfsFacadeBackendStatus,
  OvnfsFacadeBackendStatusInput,
  OvnfsFacadePrepareFailure,
  OvnfsFacadePrepareInput,
  OvnfsFacadePrepareResult,
  OvnfsFacadePrepareSuccess,
  OvnfsFacadeReadInput,
  OvnfsFacadeStatusResult,
  OvnfsFacadeTaskListInput,
  OvnfsFacadeWorkspaceListInput,
  OvnfsFacadeWriteInput,
  OvnfsServiceFacade,
  OvnfsServiceFacadeErrorCode,
  OvnfsServiceFacadeOptions,
} from './ovnfsServiceFacadeTypes';

/**
 * 创建 OVNFS 宿主门面
 *
 * 默认使用 worktree 后端；只有显式启用 OVNFS 且适配可用时才选择
 * OVNFS，启用但不可用时保留显式回退信息。
 *
 * @param options 门面创建选项
 * @returns 宿主门面实例
 */
export function createOvnfsServiceFacade(
  options: OvnfsServiceFacadeOptions = {},
): OvnfsServiceFacade {
  // 任务注册表实例
  const registry = options.registry ?? createOvnfsTaskRegistry({
    maxTasks: options.maxTasks,
    maxHistory: options.maxHistory,
    now: options.now,
  });
  // 任务工作区句柄映射
  const handles = new Map<string, OvnfsTaskWorkspaceHandle>();
  // 任务级 OVNFS 服务分配器
  const taskServices = createOvnfsTaskServiceCore({
    maxOvnfsTasks: options.maxOvnfsTasks,
    factory: options.serviceFactory,
  });
  // 门面运行上下文
  const context: OvnfsFacadeContext = { registry, handles, taskServices };
  return {
    prepare: (input) => prepareFacadeTask(input, context),
    status: (taskId) => statusFacadeTask(taskId, context),
    list: createFacadeList(context),
    read: (input) => readFacadeTask(input, context),
    write: (input) => writeFacadeTask(input, context),
    release: (input) => releaseFacadeTask(input, context),
    cleanupAll: (input) => cleanupAllFacadeTasks(input, context),
    backendStatus: (input) => readFacadeBackendStatus(input, context),
  };
}
