/**
 * OVNFS 域写入动作 — 宿主门面单例、状态与受控生命周期/读写动作。
 */

import {
  createOvnfsServiceFacade,
  type OvnfsServiceFacade,
} from '../../../../aiRuntime/ide/ovnfs/ovnfsServiceFacadeCore';
import {
  mapOvnfsWorkspaceFailure,
  readOvnfsMainRoot,
  readOvnfsMaxFileSize,
  readOvnfsPolicy,
  readOvnfsTaskId,
  readOvnfsWorkspaceListInput,
} from './ovnfsInput';
import {
  Phase7RuntimeDomainError,
  type Phase7DomainAction,
  type Phase7DomainContext,
} from './types';
import {
  readOptionalBoolean,
  readOptionalString,
  readRequiredString,
} from './support';

/** 进程内共享的 OVNFS 宿主门面（惰性创建） */
let facade: OvnfsServiceFacade | null = null;

/** 获取 OVNFS 宿主门面 */
function getFacade(): OvnfsServiceFacade {
  if (!facade) {
    facade = createOvnfsServiceFacade();
  }
  return facade;
}

/** 读取 OVNFS 后端状态 */
export function readOvnfsStatus(context: Phase7DomainContext): Record<string, unknown> {
  /** 后端状态 */
  const status = getFacade().backendStatus({
    policy: readOvnfsPolicy(context.payload),
    ovnfsAvailable: readOptionalBoolean(context.payload, 'ovnfsAvailable'),
    worktreeAvailable: readOptionalBoolean(context.payload, 'worktreeAvailable'),
  });
  return { domain: 'ovnfs', ...status };
}

/** 准备任务工作区 */
async function prepareTask(context: Phase7DomainContext): Promise<Record<string, unknown>> {
  /** 准备工作区结果 */
  const result = await getFacade().prepare({
    taskId: readOvnfsTaskId(context.payload),
    mainRoot: readOvnfsMainRoot(context.payload),
    policy: readOvnfsPolicy(context.payload),
    ovnfsAvailable: readOptionalBoolean(context.payload, 'ovnfsAvailable'),
    worktreeAvailable: readOptionalBoolean(context.payload, 'worktreeAvailable'),
    virtualRoot: readOptionalString(context.payload, 'virtualRoot'),
  });
  if (!result.ok) {
    if (result.code === 'invalid_task' || result.code === 'duplicate_task') {
      throw new Phase7RuntimeDomainError('invalid-payload', result.reason);
    }
    if (result.code === 'max_tasks') {
      throw new Phase7RuntimeDomainError('denied', result.reason);
    }
    throw new Phase7RuntimeDomainError('domain-error', result.reason);
  }
  return { domain: 'ovnfs', ...result };
}

/** 释放任务工作区 */
async function releaseTask(context: Phase7DomainContext): Promise<Record<string, unknown>> {
  /** 释放结果 */
  const result = await getFacade().release({
    taskId: readOvnfsTaskId(context.payload),
    success: readOptionalBoolean(context.payload, 'success') ?? true,
  });
  return { domain: 'ovnfs', ...result };
}

/** 全量清理活跃任务 */
async function cleanupTasks(context: Phase7DomainContext): Promise<Record<string, unknown>> {
  /** 清理结果 */
  const result = await getFacade().cleanupAll({
    success: readOptionalBoolean(context.payload, 'success') ?? true,
  });
  return { domain: 'ovnfs', ...result };
}

/** 列出任务注册表或任务工作区目录 */
async function listTasks(context: Phase7DomainContext): Promise<Record<string, unknown>> {
  /** 可选任务标识 */
  const taskId = readOptionalString(context.payload, 'taskId');
  if (taskId === undefined) {
    /** 注册表视图 */
    const registry = getFacade().list({
      includeReleased: readOptionalBoolean(context.payload, 'includeReleased') === true,
    });
    return { domain: 'ovnfs', ...registry };
  }
  /** 工作区目录结果 */
  const result = await getFacade().list(readOvnfsWorkspaceListInput(context.payload));
  if (!result.ok) {
    mapOvnfsWorkspaceFailure(result);
  }
  return { domain: 'ovnfs', ...result };
}

/** 读取任务工作区文本 */
async function readTask(context: Phase7DomainContext): Promise<Record<string, unknown>> {
  /** 读取结果 */
  const result = await getFacade().read({
    taskId: readOvnfsTaskId(context.payload),
    relativePath: readRequiredString(context.payload, 'relativePath'),
  });
  if (!result.ok) {
    mapOvnfsWorkspaceFailure(result);
  }
  if (result.sizeBytes > readOvnfsMaxFileSize(context.payload)) {
    throw new Phase7RuntimeDomainError('denied', 'file exceeds the configured size limit');
  }
  return { domain: 'ovnfs', ...result };
}

/** 写入任务工作区文本 */
async function writeTask(context: Phase7DomainContext): Promise<Record<string, unknown>> {
  /** 待写入内容 */
  const content = context.payload.content;
  if (typeof content !== 'string') {
    throw new Phase7RuntimeDomainError('invalid-payload', 'content must be a string');
  }
  if (Buffer.byteLength(content, 'utf8') > readOvnfsMaxFileSize(context.payload)) {
    throw new Phase7RuntimeDomainError('denied', 'file exceeds the configured size limit');
  }
  /** 写入结果 */
  const result = await getFacade().write({
    taskId: readOvnfsTaskId(context.payload),
    relativePath: readRequiredString(context.payload, 'relativePath'),
    content,
  });
  if (!result.ok) {
    mapOvnfsWorkspaceFailure(result);
  }
  return { domain: 'ovnfs', ...result };
}

/** OVNFS 写入动作表 */
export const ovnfsWriteActions: Record<string, Phase7DomainAction> = {
  prepare: prepareTask,
  release: releaseTask,
  cleanupAll: cleanupTasks,
  list: listTasks,
  read: readTask,
  write: writeTask,
};
