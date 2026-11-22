/**
 * OVNFS 多任务注册表支撑函数
 *
 * 职责：封装默认上限、运行上下文、标识/所有者归一与任务摘要转换，
 * 供注册表核心与清理模块共享。
 */
import type { OvnfsTaskRegistryStorage } from './ovnfsTaskRegistryStorageCore';
import type {
  OvnfsTaskOwner,
  OvnfsTaskRegistryEntry,
  OvnfsTaskRegistryTask,
} from './ovnfsTaskRegistryTypes';

/** 默认最大并发任务数 */
export const DEFAULT_MAX_TASKS = 16;

/** 默认完成历史上限 */
export const DEFAULT_MAX_HISTORY = 20;

/** 注册表运行上下文 */
export interface RegistryContext {
  /** 内存存储 */
  storage: OvnfsTaskRegistryStorage;
  /** 时间源 */
  now: () => number;
}

/** 创建任务条目入参 */
export interface CreateEntryInput {
  /** 任务标识 */
  taskId: string;
  /** 所有者元数据 */
  owner: OvnfsTaskOwner;
  /** 工作区句柄 */
  handle: OvnfsTaskRegistryEntry['handle'];
  /** 注册时间戳 */
  now: number;
}

/**
 * 归一化数量选项
 *
 * @param value 原始值
 * @param fallback 缺省值
 * @returns 非负整数
 */
export function normalizeCount(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.floor(value));
}

/**
 * 归一化任务标识
 *
 * @param taskId 原始标识
 * @returns 去空白后的标识
 */
export function normalizeTaskId(taskId: string): string {
  return taskId.trim();
}

/**
 * 归一化所有者元数据
 *
 * @param owner 原始所有者
 * @returns 去除标识空白后的副本
 */
export function normalizeOwner(owner: OvnfsTaskOwner): OvnfsTaskOwner {
  // 复制附加元数据，避免调用方后续修改污染注册表
  const metadata = owner.metadata === undefined ? undefined : { ...owner.metadata };
  return {
    id: owner.id.trim(),
    ...(owner.label === undefined ? {} : { label: owner.label }),
    ...(metadata === undefined ? {} : { metadata }),
  };
}

/**
 * 转换为对外任务摘要
 *
 * @param entry 内部条目
 * @returns 不含句柄的任务摘要
 */
export function toTask(entry: OvnfsTaskRegistryEntry): OvnfsTaskRegistryTask {
  return {
    taskId: entry.taskId,
    owner: entry.owner,
    backend: entry.backend,
    workspaceRoot: entry.workspaceRoot,
    status: entry.status,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    ...(entry.releasedAt === undefined ? {} : { releasedAt: entry.releasedAt }),
    ...(entry.cleanupReason === undefined ? {} : { cleanupReason: entry.cleanupReason }),
  };
}

/**
 * 创建活跃任务条目
 *
 * @param input 条目入参
 * @returns 活跃任务条目
 */
export function createEntry(input: CreateEntryInput): OvnfsTaskRegistryEntry {
  return {
    taskId: input.taskId,
    owner: normalizeOwner(input.owner),
    handle: input.handle,
    backend: input.handle.backend,
    workspaceRoot: input.handle.workspaceRoot,
    status: 'active',
    createdAt: input.now,
    updatedAt: input.now,
  };
}

/**
 * 提取异常文本
 *
 * @param error 未知异常
 * @returns 可读文本
 */
export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
