/**
 * OVNFS 宿主门面支撑函数
 *
 * 职责：封装门面运行上下文、虚拟路径映射、缺失任务失败与
 * 准备结果转换，供生命周期与文件操作模块共享。
 */
import { toVirtualPath, type OvnfsVirtualMount } from './ovnfsPathCore';
import type {
  OvnfsTaskRegistry,
  OvnfsTaskRegistryAcquireFailure,
  OvnfsTaskRegistryEntry,
} from './ovnfsTaskRegistryTypes';
import { toTask } from './ovnfsTaskRegistrySupport';
import type {
  OvnfsTaskServiceCore,
  OvnfsTaskServiceFailureCode,
} from './ovnfsTaskServiceCore';
import { getOvnfsTaskWorkspaceStatus } from './ovnfsTaskWorkspaceCleanup';
import type {
  OvnfsTaskWorkspaceHandle,
  OvnfsTaskWorkspacePrepareResult,
} from './ovnfsTaskWorkspaceTypes';
import { createWorkspaceFailure } from './ovnfsWorkspaceServiceAccess';
import type { OvnfsWorkspaceFailure } from './ovnfsWorkspaceServiceTypes';
import type { OvnfsWorkspaceBackendSelection } from './ovnfsWorkspaceBackendCore';
import type {
  OvnfsFacadePrepareFailure,
  OvnfsFacadePrepareSuccess,
} from './ovnfsServiceFacadeTypes';
import type { OvnfsWalkSkipped } from './ovnfsWorkspaceWalkTypes';

/** 门面运行上下文 */
export interface OvnfsFacadeContext {
  /** 任务注册表 */
  registry: OvnfsTaskRegistry;
  /** 任务工作区句柄映射 */
  handles: Map<string, OvnfsTaskWorkspaceHandle>;
  /** 任务级 OVNFS 服务分配器 */
  taskServices: OvnfsTaskServiceCore;
}

/** 虚拟路径映射结果 */
export type FacadeVirtualPathOutcome =
  | { ok: true; virtualPath: string }
  | { ok: false; failure: OvnfsWorkspaceFailure };

/**
 * 构建空跳过统计
 *
 * @returns 全零跳过统计
 */
export function emptySkipped(): OvnfsWalkSkipped {
  return { hidden: 0, ignored: 0, symlinks: 0, escapes: 0 };
}

/**
 * 构建任务工作区的虚拟挂载定义
 *
 * @param handle 工作区句柄
 * @returns 虚拟挂载定义
 */
function toFacadeMount(handle: OvnfsTaskWorkspaceHandle): OvnfsVirtualMount {
  return {
    workspaceRoot: handle.workspaceRoot,
    virtualRoot: handle.virtualRoot ?? '/workspace',
  };
}

/**
 * 把工作区相对路径映射为虚拟路径
 *
 * @param handle 工作区句柄
 * @param relativePath 工作区相对路径
 * @returns 映射结果或失败
 */
export function mapVirtualPath(
  handle: OvnfsTaskWorkspaceHandle,
  relativePath: string,
): FacadeVirtualPathOutcome {
  // 词法映射结果
  const mapped = toVirtualPath({ mount: toFacadeMount(handle), relativePath });
  if (!mapped.ok) {
    return { ok: false, failure: createWorkspaceFailure(mapped.code, mapped.reason, mapped.code) };
  }
  return { ok: true, virtualPath: mapped.virtualPath };
}

/**
 * 构建任务不存在的失败
 *
 * @param taskId 归一后的任务标识
 * @returns 工作区失败结果
 */
export function missingTask(taskId: string): OvnfsWorkspaceFailure {
  return createWorkspaceFailure('not_found', `任务不存在或已释放：${taskId}`);
}

/**
 * 构建准备失败结果
 *
 * @param result 注册表获取失败结果
 * @returns 门面准备失败结果
 */
export function buildPrepareFailure(
  result: OvnfsTaskRegistryAcquireFailure,
): OvnfsFacadePrepareFailure {
  // 准备阶段明细
  const prepared = result.prepared;
  // 失败明细中的后端字段
  const detail = prepared !== undefined && !prepared.ok ? prepared : undefined;
  return {
    ok: false,
    code: result.code,
    reason: result.reason,
    ...(detail?.backend === undefined ? {} : { backend: detail.backend }),
    ...(detail?.selectionReason === undefined ? {} : { selectionReason: detail.selectionReason }),
    fallback: detail?.fallback ?? false,
    ...(detail?.fallbackReason === undefined ? {} : { fallbackReason: detail.fallbackReason }),
    ...(prepared === undefined ? {} : { prepared }),
  };
}

/**
 * 构建任务级服务预留失败结果
 *
 * @param code 预留失败码
 * @param reason 可读原因
 * @param selection 后端选择结果
 * @returns 门面准备失败结果
 */
export function buildTaskServiceFailure(
  code: OvnfsTaskServiceFailureCode,
  reason: string,
  selection: OvnfsWorkspaceBackendSelection,
): OvnfsFacadePrepareFailure {
  return {
    ok: false,
    code,
    reason,
    backend: selection.backend,
    selectionReason: selection.reason,
    fallback: selection.fallback,
  };
}

/**
 * 构建准备成功结果
 *
 * @param entry 注册表任务条目
 * @param prepared 准备阶段明细
 * @returns 门面准备成功结果
 */
export function buildPrepareSuccess(
  entry: OvnfsTaskRegistryEntry,
  prepared: OvnfsTaskWorkspacePrepareResult | undefined,
): OvnfsFacadePrepareSuccess {
  // 成功准备明细
  const success = prepared !== undefined && prepared.ok ? prepared : undefined;
  // 实时工作区状态
  const workspace = getOvnfsTaskWorkspaceStatus(entry.handle);
  // 缺省后端选择原因
  const selectionReason = success?.selectionReason
    ?? (entry.backend === 'ovnfs' ? 'ovnfs_enabled' as const : 'ovnfs_disabled' as const);
  return {
    ok: true,
    task: toTask(entry),
    workspace,
    backend: entry.backend,
    selectionReason,
    fallback: success?.fallback ?? false,
    ...(success?.fallbackReason === undefined ? {} : { fallbackReason: success.fallbackReason }),
    entries: success?.entries ?? [],
    truncated: success?.truncated ?? false,
    ...(success?.truncatedBy === undefined ? {} : { truncatedBy: success.truncatedBy }),
    totalBytes: success?.totalBytes ?? 0,
    skipped: success?.skipped ?? emptySkipped(),
    message: success?.message ?? `任务工作区已注册：${entry.taskId}`,
  };
}
