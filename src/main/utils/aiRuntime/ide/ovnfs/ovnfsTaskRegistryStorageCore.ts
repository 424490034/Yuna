/**
 * OVNFS 多任务注册表内存存储
 *
 * 职责：维护活跃任务、预留槽位与有界完成历史；状态仅驻留内存，
 * 不写磁盘，进程结束后自然释放。
 */
import type { OvnfsTaskRegistryEntry } from './ovnfsTaskRegistryTypes';

/** 槽位预留结果 */
export type OvnfsTaskRegistryReserveResult =
  | { ok: true }
  | { ok: false; code: 'duplicate_task' | 'max_tasks'; reason: string };

/** 内存存储创建选项 */
export interface OvnfsTaskRegistryStorageOptions {
  /** 最大活跃与预留任务数 */
  maxTasks: number;
  /** 完成历史上限，0 表示不保留 */
  maxHistory: number;
}

/** 释放存储条目入参 */
export interface OvnfsTaskRegistryStoreReleaseInput {
  /** 任务标识 */
  taskId: string;
  /** 清理说明 */
  cleanupReason: string;
  /** 释放时间戳 */
  timestamp: number;
}

/** 内存注册表存储接口 */
export interface OvnfsTaskRegistryStorage {
  /** 预留任务槽位，拦截重复与超限 */
  reserve(taskId: string): OvnfsTaskRegistryReserveResult;
  /** 取消预留槽位 */
  cancel(taskId: string): void;
  /** 提交预留并写入活跃任务 */
  commit(entry: OvnfsTaskRegistryEntry): void;
  /** 读取活跃任务 */
  getActive(taskId: string): OvnfsTaskRegistryEntry | undefined;
  /** 列出活跃任务 */
  listActive(): OvnfsTaskRegistryEntry[];
  /** 列出完成历史 */
  listReleased(): OvnfsTaskRegistryEntry[];
  /** 将任务移入有界完成历史 */
  moveToReleased(input: OvnfsTaskRegistryStoreReleaseInput): OvnfsTaskRegistryEntry | undefined;
  /** 活跃任务数量 */
  activeCount(): number;
}

/**
 * 创建内存注册表存储
 *
 * @param options 存储选项
 * @returns 内存存储实例
 */
export function createOvnfsTaskRegistryStorage(
  options: OvnfsTaskRegistryStorageOptions,
): OvnfsTaskRegistryStorage {
  // 活跃任务表
  const active = new Map<string, OvnfsTaskRegistryEntry>();
  // 正在准备中的预留任务集合
  const pending = new Set<string>();
  // 有界完成历史
  const released: OvnfsTaskRegistryEntry[] = [];

  return {
    reserve(taskId) {
      if (active.has(taskId) || pending.has(taskId)) {
        return { ok: false, code: 'duplicate_task', reason: `任务已存在：${taskId}` };
      }
      if (active.size + pending.size >= options.maxTasks) {
        return {
          ok: false,
          code: 'max_tasks',
          reason: `活跃任务数已达上限 ${options.maxTasks}`,
        };
      }
      pending.add(taskId);
      return { ok: true };
    },

    cancel(taskId) {
      pending.delete(taskId);
    },

    commit(entry) {
      pending.delete(entry.taskId);
      active.set(entry.taskId, entry);
    },

    getActive(taskId) {
      return active.get(taskId);
    },

    listActive() {
      return [...active.values()];
    },

    listReleased() {
      return [...released];
    },

    moveToReleased(input) {
      // 待释放的活跃任务
      const current = active.get(input.taskId);
      if (!current) return undefined;
      active.delete(input.taskId);
      // 释放后的历史快照
      const snapshot: OvnfsTaskRegistryEntry = {
        ...current,
        status: 'released',
        updatedAt: input.timestamp,
        releasedAt: input.timestamp,
        cleanupReason: input.cleanupReason,
      };
      if (options.maxHistory > 0) {
        released.push(snapshot);
        while (released.length > options.maxHistory) {
          released.shift();
        }
      }
      return snapshot;
    },

    activeCount() {
      return active.size;
    },
  };
}
