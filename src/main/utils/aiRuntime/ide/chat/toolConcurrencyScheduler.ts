// info toolConcurrencyScheduler — IDE 工具依赖感知并发调度层（effect 冲突判定 + 全局限流）
// info 调度语义（依赖感知模型，替代 shared/exclusive 粗粒度屏障）：
// info - 同批调用默认全部立即启动；每个调用只等待「更早发起且与它冲突」的前序调用结算
// info - 读读不冲突（多路 read/glob/grep 并行）；读写/写写仅同文件冲突（不同文件在途并行）
// info - 命令/求值/交互/未知工具为屏障，与任何调用冲突（串行，fail-safe）
// info - 结果顺序与错误传播不受调度影响：仅重排启动时机，execute 的入参/返回/异常原样透传给 AI SDK
// info - 状态随本轮 ToolSet 包装闭包创建，生命周期与对话轮一致（buildIdeToolSet 每轮重建工具集），跨轮天然隔离无残留

import type { ToolSet } from 'ai';
import { effectWaitsFor, resolveIdeToolEffect, type IdeToolEffect } from './toolEffectCore';

/** 同时执行工具数上限（防大批量读/写在途打盘；默认与 IDE_MAX_SHARED_TOOL_CONCURRENCY 一致） */
export const IDE_MAX_SHARED_TOOL_CONCURRENCY = 10;

/**
 * 只读类工具白名单：供 live steering 竞速判定「可安全让位」的只读工具。
 * 依赖感知调度改用 effect 冲突判定，本集合仅保留给 steering 复用（不再决定调度类别）。
 */
const IDE_SHARED_CONCURRENCY_TOOLS = new Set([
  // info 工作区只读
  'read_file',
  'glob',
  'grep',
  'list_dir',
  'view_image',
  'memory_read',
  'lsp',
  'lsp_diagnostics',
  // info IDE 原生主读工具
  'read',
  // info 后台作业观察与后台子任务派发（TaskCreate 立即返回 taskId，子代理后台运行）
  'job_status',
  'TaskList',
  'TaskGet',
  'TaskOutput',
  'TaskCreate',
  // info MCP 资源与工具发现
  'list_mcp_resources',
  'read_mcp_resource',
  'tool_search',
  // info Web 只读
  'web__search',
  'web__fetch',
  // info UI 边界标记（无副作用）
  'begin_outcome',
]);

/**
 * 工具只读判定：白名单内视为 shared（供 live steering 竞速用），其余视为 exclusive。
 * @param name 工具注册名
 * @returns 'shared' 只读可竞速 | 'exclusive' 其他
 */
export function classifyIdeToolConcurrency(name: string): 'shared' | 'exclusive' {
  return IDE_SHARED_CONCURRENCY_TOOLS.has(name) ? 'shared' : 'exclusive';
}

/** 在途调用登记项：发起序号 + effect + 结算信号 */
interface InFlightToolCall {
  /** 发起序号（严格递增，决定「更早」方向） */
  seq: number;
  /** 副作用描述 */
  effect: IdeToolEffect;
  /** 结算信号（执行完成或失败后 resolve） */
  done: Promise<void>;
}

/**
 * 创建依赖感知并发调度器实例（在途登记随闭包存活，生命周期与一轮对话一致）。
 * 单独导出以便 tool_search 动态回填场景复用同一调度状态：
 * 回填的新 MCP 工具经 wrapTool 包装后并入最终工具集，冲突判定与初始工具一致。
 * @param options.maxSharedConcurrency 同时执行上限（默认 10；现对全部工具生效）
 * @returns wrapTool 单工具包装函数（保持原工具描述/schema，仅调度 execute）
 */
export function createIdeConcurrencyScheduler(options?: {
  maxSharedConcurrency?: number;
}): { wrapTool: (name: string, tool: unknown) => unknown } {
  const limit = options?.maxSharedConcurrency ?? IDE_MAX_SHARED_TOOL_CONCURRENCY;

  // info 在途调用登记：仅登记尚未结算的调用，结算即移除（含发起序号用于方向判定）
  const inFlight: InFlightToolCall[] = [];
  // info 发起序号：严格递增，保证等待只指向更早调用（无环）
  let seqCounter = 0;

  // info 全局限流信号量状态：可用槽位计数 + 满载时的等待队列
  let slots = limit;
  const slotWaiters: Array<() => void> = [];

  /** 获取执行槽位（满载时排队等待移交） */
  const acquireSlot = async (): Promise<void> => {
    if (slots > 0) {
      slots -= 1;
      return;
    }
    // info 等待唤醒：槽位由 releaseSlot 直接移交（不先增再减），恢复后无需自减，避免唤醒间隙被新调用抢占造成瞬时超额
    await new Promise<void>((resolve) => slotWaiters.push(resolve));
  };

  /** 释放执行槽位（有等待者时直接移交槽位，否则归还计数） */
  const releaseSlot = (): void => {
    const next = slotWaiters.shift();
    if (next) {
      next();
      return;
    }
    slots += 1;
  };

  /**
   * 按依赖冲突语义调度一次工具执行
   * @param effect 本次调用副作用
   * @param task 实际执行体（原工具 execute）
   * @returns 工具执行结果 Promise（错误原样传播给 AI SDK）
   */
  const runScheduled = (
    effect: IdeToolEffect,
    task: () => Promise<unknown>,
  ): Promise<unknown> => {
    const seq = seqCounter;
    seqCounter += 1;
    // info 同步快照需要等待的更早冲突调用（此后不再新增等待目标，避免与后发调用成环）
    const waits: Promise<void>[] = [];
    for (const entry of inFlight) {
      if (entry.seq < seq && effectWaitsFor(entry.effect, effect)) {
        waits.push(entry.done);
      }
    }
    // info 登记自身结算信号并加入在途表：后续冲突调用会等待本调用的 done
    let settle!: () => void;
    const done = new Promise<void>((resolve) => {
      settle = resolve;
    });
    const self: InFlightToolCall = { seq, effect, done };
    inFlight.push(self);
    return Promise.all(waits)
      .then(acquireSlot)
      .then(task)
      .finally(() => {
        // info 先放行等待者与槽位，再从在途表移除，保证等待者与登记视图一致
        settle();
        const index = inFlight.indexOf(self);
        if (index >= 0) {
          inFlight.splice(index, 1);
        }
        releaseSlot();
      });
  };

  /**
   * 包装单个工具：仅替换 execute 为调度版本，其余字段原样保留
   * @param name 工具注册名（决定 effect 类别与路径）
   * @param tool 原始工具定义
   * @returns 调度包装后的工具定义（无 execute 时原样返回）
   */
  const wrapTool = (name: string, tool: unknown): unknown => {
    const entry = tool as { execute?: unknown } | undefined;
    if (!entry || typeof entry.execute !== 'function') {
      return tool;
    }
    const originalExecute = entry.execute as (
      input: unknown,
      options: unknown,
    ) => Promise<unknown>;
    return {
      ...entry,
      execute: (input: unknown, options: unknown): Promise<unknown> =>
        runScheduled(resolveIdeToolEffect(name, input), () =>
          originalExecute(input, options),
        ),
    };
  };

  return { wrapTool };
}

/**
 * 为 ToolSet 中每个带 execute 的工具包装依赖感知调度（返回新对象，原工具描述/schema 等字段保留）
 * @param toolSet AI SDK 工具集（buildIdeToolSet 产物）
 * @param options.maxSharedConcurrency 同时执行上限（默认 10）
 * @returns 包装后的 ToolSet（在途登记/限流状态随闭包存活，生命周期同本轮对话）
 */
export function wrapToolsWithConcurrencySchedule(
  toolSet: ToolSet,
  options?: { maxSharedConcurrency?: number },
): ToolSet {
  const { wrapTool } = createIdeConcurrencyScheduler(options);

  // info 逐工具包装：仅替换 execute，其余字段（description/inputSchema/outputSchema 等）原样保留
  const wrapped: Record<string, unknown> = {};
  for (const [name, tool] of Object.entries(toolSet)) {
    wrapped[name] = wrapTool(name, tool);
  }
  return wrapped as ToolSet;
}
