/**
 * OVNFS 任务级工作区服务分配
 *
 * 职责：为每个 OVNFS 任务预留独立服务实例，限制并发 OVNFS 任务数量，
 * 在提交、取消或释放时回收槽位，避免多个任务共享单一挂载注册表。
 */
import { normalizeCount, normalizeTaskId } from './ovnfsTaskRegistrySupport';
import { createOvnfsWorkspaceService } from './ovnfsWorkspaceServiceCore';
import type { OvnfsWorkspaceService } from './ovnfsWorkspaceServiceTypes';

/** 默认最大并发 OVNFS 任务数 */
export const DEFAULT_MAX_OVNFS_TASKS = 16;

/** 任务级服务预留失败码 */
export type OvnfsTaskServiceFailureCode =
  | 'invalid_task'
  | 'duplicate_task'
  | 'max_ovnfs_tasks';

/** 任务级服务预留结果 */
export type OvnfsTaskServiceReserveResult =
  | { ok: true; service: OvnfsWorkspaceService }
  | { ok: false; code: OvnfsTaskServiceFailureCode; reason: string };

/** 任务级服务创建选项 */
export interface OvnfsTaskServiceCoreOptions {
  /** 最大并发 OVNFS 任务数，缺省 16 */
  maxOvnfsTasks?: number;
  /** 独立服务工厂，缺省创建真实工作区服务 */
  factory?: () => OvnfsWorkspaceService;
}

/** 任务级服务预留入参 */
export interface OvnfsTaskServiceReserveInput {
  /** 任务标识 */
  taskId: string;
  /** 调用方首选服务，已被其他任务绑定时自动改用工厂实例 */
  preferred?: OvnfsWorkspaceService;
}

/** 任务级服务分配接口 */
export interface OvnfsTaskServiceCore {
  /** 预留任务槽位与服务实例 */
  reserve(input: OvnfsTaskServiceReserveInput): OvnfsTaskServiceReserveResult;
  /** 提交预留为活跃任务 */
  commit(taskId: string): void;
  /** 取消预留并解绑服务 */
  cancel(taskId: string): void;
  /** 释放活跃任务并解绑服务 */
  release(taskId: string): void;
  /** 当前活跃与预留任务总数 */
  count(): number;
  /** 最大并发 OVNFS 任务数 */
  limit(): number;
  /** 任务是否已预留或活跃 */
  has(taskId: string): boolean;
}

/**
 * 创建任务级服务分配器
 *
 * 同一服务实例不会被两个任务同时绑定；并发上限在预留阶段拦截。
 *
 * @param options 创建选项
 * @returns 任务级服务分配器
 */
export function createOvnfsTaskServiceCore(
  options: OvnfsTaskServiceCoreOptions = {},
): OvnfsTaskServiceCore {
  // 最大并发 OVNFS 任务数
  const maxOvnfsTasks = normalizeCount(options.maxOvnfsTasks, DEFAULT_MAX_OVNFS_TASKS);
  // 独立服务工厂
  const factory = options.factory ?? (() => createOvnfsWorkspaceService());
  // 已提交的活跃任务服务
  const active = new Map<string, OvnfsWorkspaceService>();
  // 准备中的预留任务服务
  const pending = new Map<string, OvnfsWorkspaceService>();
  // 已被任务绑定的服务集合
  const bound = new Set<OvnfsWorkspaceService>();

  return {
    reserve(input) {
      // 归一后的任务标识
      const taskId = normalizeTaskId(input.taskId);
      if (!taskId) {
        return { ok: false, code: 'invalid_task', reason: '任务标识不能为空' };
      }
      if (active.has(taskId) || pending.has(taskId)) {
        return { ok: false, code: 'duplicate_task', reason: `任务已存在：${taskId}` };
      }
      if (active.size + pending.size >= maxOvnfsTasks) {
        return {
          ok: false,
          code: 'max_ovnfs_tasks',
          reason: `活跃 OVNFS 任务数已达上限 ${maxOvnfsTasks}`,
        };
      }
      // 首选服务是否仍可绑定
      const reusable = input.preferred !== undefined && !bound.has(input.preferred);
      // 当前任务独占的服务实例
      const service = reusable && input.preferred ? input.preferred : factory();
      pending.set(taskId, service);
      bound.add(service);
      return { ok: true, service };
    },

    commit(taskId) {
      // 归一后的任务标识
      const normalized = normalizeTaskId(taskId);
      // 待提交的预留服务
      const service = pending.get(normalized);
      if (service === undefined) return;
      pending.delete(normalized);
      active.set(normalized, service);
    },

    cancel(taskId) {
      // 归一后的任务标识
      const normalized = normalizeTaskId(taskId);
      // 待取消的预留服务
      const service = pending.get(normalized);
      if (service === undefined) return;
      pending.delete(normalized);
      bound.delete(service);
    },

    release(taskId) {
      // 归一后的任务标识
      const normalized = normalizeTaskId(taskId);
      // 待释放的活跃服务
      const service = active.get(normalized);
      if (service === undefined) return;
      active.delete(normalized);
      bound.delete(service);
    },

    count() {
      return active.size + pending.size;
    },

    limit() {
      return maxOvnfsTasks;
    },

    has(taskId) {
      // 归一后的任务标识
      const normalized = normalizeTaskId(taskId);
      return active.has(normalized) || pending.has(normalized);
    },
  };
}
