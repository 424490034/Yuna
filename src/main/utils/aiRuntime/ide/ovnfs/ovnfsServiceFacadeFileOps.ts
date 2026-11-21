/**
 * OVNFS 宿主门面文件操作
 *
 * 职责：按任务后端分派目录列表与文件读写，OVNFS 后端委托工作区服务，
 * worktree 后端复用真实目录映射与有界遍历。
 */
import type { OvnfsTaskRegistryListResult } from './ovnfsTaskRegistryTypes';
import { createWorkspaceFailure } from './ovnfsWorkspaceServiceAccess';
import type {
  OvnfsWorkspaceListOutcome,
  OvnfsWorkspaceReadOutcome,
  OvnfsWorkspaceWriteOutcome,
} from './ovnfsWorkspaceServiceTypes';
import {
  listWorktreeWorkspace,
  readWorktreeText,
  writeWorktreeText,
} from './ovnfsServiceFacadeWorktreeIo';
import {
  mapVirtualPath,
  missingTask,
  type OvnfsFacadeContext,
} from './ovnfsServiceFacadeSupport';
import type {
  OvnfsFacadeReadInput,
  OvnfsFacadeTaskListInput,
  OvnfsFacadeWorkspaceListInput,
  OvnfsFacadeWriteInput,
  OvnfsServiceFacade,
} from './ovnfsServiceFacadeTypes';
import { listFacadeTasks } from './ovnfsServiceFacadeTaskLifecycle';

/**
 * 有界列出任务工作区目录
 *
 * @param options 工作区列表选项
 * @param context 门面运行上下文
 * @returns 列表结果或失败
 */
export async function listFacadeWorkspace(
  options: OvnfsFacadeWorkspaceListInput,
  context: OvnfsFacadeContext,
): Promise<OvnfsWorkspaceListOutcome> {
  // 归一后的任务标识
  const taskId = options.taskId.trim();
  // 任务工作区句柄
  const handle = context.handles.get(taskId);
  if (!handle) return missingTask(taskId);
  if (handle.backend === 'worktree') {
    return listWorktreeWorkspace({
      handle,
      request: {
        relativePath: options.relativePath,
        ignore: options.ignore,
        maxDepth: options.maxDepth,
        maxEntries: options.maxEntries,
        maxBytes: options.maxBytes,
        includeHidden: options.includeHidden,
        followSymlinks: options.followSymlinks,
      },
    });
  }
  if (!handle.service) {
    return createWorkspaceFailure('io_error', '任务缺少 OVNFS 服务上下文');
  }
  // 虚拟路径映射结果
  const mapped = mapVirtualPath(handle, options.relativePath ?? '');
  if (!mapped.ok) return mapped.failure;
  return handle.service.list({
    virtualPath: mapped.virtualPath,
    ignore: options.ignore,
    maxDepth: options.maxDepth,
    maxEntries: options.maxEntries,
    maxBytes: options.maxBytes,
    includeHidden: options.includeHidden,
    followSymlinks: options.followSymlinks,
  });
}

/**
 * 读取任务工作区文本
 *
 * @param input 读取入参
 * @param context 门面运行上下文
 * @returns 读取结果或失败
 */
export async function readFacadeTask(
  input: OvnfsFacadeReadInput,
  context: OvnfsFacadeContext,
): Promise<OvnfsWorkspaceReadOutcome> {
  // 归一后的任务标识
  const taskId = input.taskId.trim();
  // 任务工作区句柄
  const handle = context.handles.get(taskId);
  if (!handle) return missingTask(taskId);
  if (handle.backend === 'worktree') {
    return readWorktreeText({ handle, request: { relativePath: input.relativePath } });
  }
  if (!handle.service) {
    return createWorkspaceFailure('io_error', '任务缺少 OVNFS 服务上下文');
  }
  // 虚拟路径映射结果
  const mapped = mapVirtualPath(handle, input.relativePath);
  if (!mapped.ok) return mapped.failure;
  return handle.service.readText({ virtualPath: mapped.virtualPath });
}

/**
 * 写入任务工作区文本
 *
 * @param input 写入入参
 * @param context 门面运行上下文
 * @returns 写入结果或失败
 */
export async function writeFacadeTask(
  input: OvnfsFacadeWriteInput,
  context: OvnfsFacadeContext,
): Promise<OvnfsWorkspaceWriteOutcome> {
  // 归一后的任务标识
  const taskId = input.taskId.trim();
  // 任务工作区句柄
  const handle = context.handles.get(taskId);
  if (!handle) return missingTask(taskId);
  if (handle.backend === 'worktree') {
    return writeWorktreeText({
      handle,
      request: { relativePath: input.relativePath, content: input.content },
    });
  }
  if (!handle.service) {
    return createWorkspaceFailure('io_error', '任务缺少 OVNFS 服务上下文');
  }
  // 虚拟路径映射结果
  const mapped = mapVirtualPath(handle, input.relativePath);
  if (!mapped.ok) return mapped.failure;
  return handle.service.writeText({ virtualPath: mapped.virtualPath, content: input.content });
}

/**
 * 创建门面 list 方法
 *
 * 不含任务标识时返回注册表视图，包含任务标识时返回工作区目录条目。
 *
 * @param context 门面运行上下文
 * @returns 可重载的 list 方法
 */
export function createFacadeList(context: OvnfsFacadeContext): OvnfsServiceFacade['list'] {
  function list(): OvnfsTaskRegistryListResult;
  function list(options: OvnfsFacadeTaskListInput): OvnfsTaskRegistryListResult;
  function list(options: OvnfsFacadeWorkspaceListInput): Promise<OvnfsWorkspaceListOutcome>;
  function list(
    options?: OvnfsFacadeTaskListInput | OvnfsFacadeWorkspaceListInput,
  ): OvnfsTaskRegistryListResult | Promise<OvnfsWorkspaceListOutcome> {
    // 工作区列表任务标识
    const taskId = options !== undefined && 'taskId' in options ? options.taskId : undefined;
    if (typeof taskId === 'string') {
      return listFacadeWorkspace(options as OvnfsFacadeWorkspaceListInput, context);
    }
    return listFacadeTasks(options as OvnfsFacadeTaskListInput | undefined, context);
  }
  return list;
}
