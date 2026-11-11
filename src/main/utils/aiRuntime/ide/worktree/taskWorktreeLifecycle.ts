/**
 * 子任务隔离工作树生命周期
 *
 * 职责：登记活跃隔离工作树、按任务收尾（成功合入/保留补丁，失败/中断清理）、
 * 退出排水幂等收尾。具体 git 动作由注入的运行器完成，本层不直接执行 git。
 *
 * 口径：
 * - 同一任务重复收尾只执行一次（登记表移除即幂等）；
 * - 收尾异常记录告警但不向上抛出，避免阻塞退出；
 * - 退出排水先对全部活跃任务收尾，再等待在途收尾，重复调用无副作用。
 */
import { aiLogger } from '../../../logger';
import type { GitWorktreeRunner, WorktreePrepareResult } from './gitWorktreeIsolation';

/** 活跃工作树登记项 */
export interface ActiveWorktreeEntry {
  /** 工作树运行器 */
  runner: GitWorktreeRunner;
  /** 隔离目录 */
  dir: string;
}

/** 生命周期选项 */
export interface TaskWorktreeLifecycleOptions {
  /** 按主工作区根创建运行器 */
  createRunner: (mainRoot: string) => GitWorktreeRunner;
  /** 准备前清扫遗留工作树（可选） */
  beforePrepare?: (mainRoot: string) => Promise<void>;
}

/** 子任务隔离工作树生命周期 */
export interface TaskWorktreeLifecycle {
  /** 准备隔离工作树并在成功时登记 */
  prepare(input: { taskId: string; mainRoot: string }): Promise<WorktreePrepareResult>;
  /** 收尾指定任务（成功合入/保留补丁，失败清理）；重复调用幂等 */
  finalize(taskId: string, success: boolean): Promise<void>;
  /** 退出排水：收尾全部活跃工作树并等待在途收尾；重复调用幂等 */
  drain(): Promise<void>;
  /** 当前活跃工作树目录 */
  activeDirs(): string[];
  /** 是否存在指定任务的活跃工作树 */
  has(taskId: string): boolean;
  /** 活跃工作树数量 */
  size(): number;
}

/**
 * 创建子任务隔离工作树生命周期管理器
 *
 * @param options 运行器工厂与准备前钩子
 * @returns 生命周期管理器
 */
export function createTaskWorktreeLifecycle(
  options: TaskWorktreeLifecycleOptions,
): TaskWorktreeLifecycle {
  // 活跃登记表：taskId → 运行器与目录
  const active = new Map<string, ActiveWorktreeEntry>();
  // 在途收尾集合：退出排水等待其收敛
  const pending = new Set<Promise<void>>();

  /**
   * 准备隔离工作树
   *
   * @param input 任务 id 与主工作区根
   * @returns 准备结果
   */
  const prepare = async (input: {
    taskId: string;
    mainRoot: string;
  }): Promise<WorktreePrepareResult> => {
    if (options.beforePrepare) {
      await options.beforePrepare(input.mainRoot).catch((error) => {
        // info 首用清扫失败不阻断准备，仅记录
        aiLogger.warn(
          `[ide-agent] 遗留工作树清扫失败: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    }
    const runner = options.createRunner(input.mainRoot);
    const result = await runner.prepare(input.taskId);
    if (result.ok && result.dir) {
      active.set(input.taskId, { runner, dir: result.dir });
    }
    return result;
  };

  /**
   * 收尾指定任务
   *
   * @param taskId 任务 id
   * @param success 是否成功（成功合入/保留补丁，失败清理）
   */
  const finalize = (taskId: string, success: boolean): Promise<void> => {
    const entry = active.get(taskId);
    if (!entry) {
      // info 未登记或已收尾：幂等返回
      return Promise.resolve();
    }
    active.delete(taskId);
    const task = (async (): Promise<void> => {
      try {
        const result = await entry.runner.finalize({ dir: entry.dir, taskId, success });
        const log = result.ok && !result.retained ? aiLogger.info : aiLogger.warn;
        log(`[ide-agent] 子任务工作树收尾: ${result.message}`);
      } catch (error) {
        // info 收尾异常记录但不向上抛出（不得阻塞退出）
        aiLogger.warn(
          `[ide-agent] 子任务工作树收尾失败: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    })();
    pending.add(task);
    void task.then(
      () => pending.delete(task),
      () => pending.delete(task),
    );
    return task;
  };

  /**
   * 退出排水：收尾全部活跃工作树并等待在途收尾
   */
  const drain = async (): Promise<void> => {
    // info 有界重试：排水期间若有新登记的工作树，再兜一轮收尾
    let rounds = 0;
    while (active.size > 0 && rounds < 3) {
      rounds += 1;
      const taskIds = [...active.keys()];
      await Promise.all(taskIds.map((taskId) => finalize(taskId, false)));
    }
    await Promise.all([...pending]);
  };

  return {
    prepare,
    finalize,
    drain,
    activeDirs: () => [...active.values()].map((entry) => entry.dir),
    has: (taskId) => active.has(taskId),
    size: () => active.size,
  };
}
