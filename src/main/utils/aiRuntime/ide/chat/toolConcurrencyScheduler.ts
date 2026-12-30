// info toolConcurrencyScheduler — IDE 工具副作用（effect）依赖调度层。
// info 调度语义（依赖感知模型，替代 shared/exclusive 粗粒度分类决定调度）：
// info - 同批调用默认全部立即启动；每个调用只等待「更早发起且与它冲突」的前序调用结算
// info - 读读不冲突（多路 read/glob/grep 并行）；读写/写写在声明了文件键时按文件重叠收窄
// info - exec（命令/求值/交互/未知）为保守屏障，与任何前序调用串行（含 exec 自身）
// info - 结果顺序与错误传播不受调度影响：仅重排启动时机，execute 的入参/返回/异常原样透传
// info - 状态随本轮 ToolSet 包装闭包创建，生命周期与对话轮一致（buildIdeToolSet 每轮重建），跨轮天然隔离

import { Deque } from '@deepseek-ai/dsh-deque';
import type { ToolSet } from 'ai';
import {
  effectWaitsFor,
  fileOrderWaitsFor,
  type EarlierToolCallEffect,
  type ToolEffect,
} from './toolEffectCore';
import {
  canonicalizeToolFileKey,
  resolveCallEffect,
  resolveToolTouchedFiles,
  type IdeToolSafetyMetadata,
} from './toolCallSafetyCore';
import {
  readExecuteAbortSignal,
  toolAbortReason,
  waitUnlessAborted,
} from './toolAbortCore';
import type { ToolScheduleSample } from './toolScheduleTraceCore';

/** 同时执行工具数上限（防大批量读/写在途打盘；默认 10） */
export const IDE_MAX_SHARED_TOOL_CONCURRENCY = 10;

/**
 * 只读类工具白名单：仅供 live steering 竞速与断流续跑判定「可安全让位」的只读工具。
 * 调度分类改用 effect 冲突判定，本集合不再决定调度类别。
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
  // info wait/wait_agent 不在共享白名单：等待者必须等到同批注册的任务结算
  'job_status',
  'TaskList',
  'TaskGet',
  'TaskOutput',
  'TaskCreate',
  // info MCP 资源
  'list_mcp_resources',
  'read_mcp_resource',
  // info Web 只读
  'web__search',
  'web__fetch',
  // info UI 边界标记（无副作用）
  'begin_outcome',
]);

/**
 * 工具只读判定：白名单内视为 shared（供 live steering 竞速/断流续跑用），其余视为 exclusive。
 * @param name 工具注册名
 * @returns 'shared' 只读可竞速 | 'exclusive' 其他
 */
export function classifyIdeToolConcurrency(name: string): 'shared' | 'exclusive' {
  return IDE_SHARED_CONCURRENCY_TOOLS.has(name) ? 'shared' : 'exclusive';
}

/** 在途调用登记项：发起序号 + 副作用视图 + 结算信号 */
interface InFlightToolCall extends EarlierToolCallEffect {
  /** 发起序号（严格递增，决定「更早」方向） */
  readonly seq: number;
  /** 结算信号（执行完成或失败后 resolve） */
  readonly done: Promise<void>;
}

/** 调度器创建选项 */
export interface IdeToolConcurrencyOptions {
  /** 同时执行上限（默认 10） */
  maxSharedConcurrency?: number;
  /** 当前工作区根，用于归一相对与绝对文件键 */
  workspaceRoot?: string;
  /** 调度样本回调（仅用于观测，回调异常不影响工具执行） */
  observe?: (sample: ToolScheduleSample) => void;
}

/**
 * 判定后序调用是否等待某一前序调用：exec 为保守屏障；否则按 effect 规则 + 文件重叠收窄。
 * @param earlier 前序调用登记项
 * @param laterEffect 后序副作用
 * @param laterFiles 后序文件键（undefined 未知）
 * @returns 需要等待时为 true
 */
function scheduleWaitsFor(
  earlier: InFlightToolCall,
  laterEffect: ToolEffect,
  laterFiles: readonly string[] | undefined,
): boolean {
  // info exec 作为保守屏障：命令/未知与任何前序调用串行，避免同批命令交错
  if (earlier.effect === 'exec' || laterEffect === 'exec') {
    return true;
  }
  if (!effectWaitsFor(laterEffect, earlier.effect)) {
    return false;
  }
  // info 读写在声明了文件键时按重叠收窄；任一方未知则保守等待
  return fileOrderWaitsFor(laterEffect, laterFiles, earlier);
}

/**
 * 创建副作用依赖调度器实例（在途登记随闭包存活，生命周期与一轮对话一致）。
 * 单独导出以便单工具包装场景复用同一调度状态。
 * @param options 调度器创建选项
 * @returns wrapTool 单工具包装函数（保持原工具描述/schema，仅调度 execute）
 */
export function createIdeConcurrencyScheduler(
  options?: IdeToolConcurrencyOptions,
): { wrapTool: (name: string, tool: unknown) => unknown } {
  const limit = options?.maxSharedConcurrency ?? IDE_MAX_SHARED_TOOL_CONCURRENCY;
  const workspaceRoot = options?.workspaceRoot;
  const observe = options?.observe;

  // info 在途调用登记：仅登记尚未结算的调用，结算即移除（含发起序号用于方向判定）
  const inFlight: InFlightToolCall[] = [];
  // info 发起序号：严格递增，保证等待只指向更早调用（无环）
  let seqCounter = 0;

  // info 全局限流信号量状态：可用槽位计数 + 满载时的等待队列
  let slots = limit;
  const slotWaiters = new Deque<() => void>();

  /** 获取执行槽位（满载时排队等待移交；取消时立即拒绝且不占用槽位） */
  const acquireSlot = async (signal?: AbortSignal): Promise<void> => {
    if (signal?.aborted) {
      throw toolAbortReason(signal);
    }
    if (slots > 0) {
      slots -= 1;
      return;
    }
    // info 槽位由 releaseSlot 直接移交（不先增再减），恢复后无需自减，避免唤醒间隙瞬时超额
    await new Promise<void>((resolve, reject) => {
      /** 取消监听器：排队中取消时立即拒绝 */
      let onAbort: (() => void) | undefined;
      /** 槽位移交回调：若已取消则把槽位继续传给下一个等待者 */
      const grant = (): void => {
        if (onAbort) signal?.removeEventListener('abort', onAbort);
        if (signal?.aborted) {
          releaseSlot();
          return;
        }
        resolve();
      };
      slotWaiters.pushBack(grant);
      if (signal) {
        onAbort = () => reject(toolAbortReason(signal));
        signal.addEventListener('abort', onAbort, { once: true });
      }
    });
  };

  /** 释放执行槽位（有等待者时直接移交槽位，否则归还计数） */
  const releaseSlot = (): void => {
    const next = slotWaiters.popFront();
    if (next) {
      next();
      return;
    }
    slots += 1;
  };

  /**
   * 按依赖冲突语义调度一次工具执行
   * @param effect 本次调用副作用
   * @param files 本次调用文件键（undefined 未知）
   * @param task 实际执行体（原工具 execute）
   * @returns 工具执行结果 Promise（错误原样传播给 AI SDK）
   */
  const runScheduled = (
    name: string,
    effect: ToolEffect,
    files: readonly string[] | undefined,
    args: Readonly<Record<string, unknown>>,
    task: () => Promise<unknown>,
    signal?: AbortSignal,
  ): Promise<unknown> => {
    const seq = seqCounter;
    seqCounter += 1;
    /** 进入调度的时刻，用于统计等待耗时 */
    const queuedAt = Date.now();
    // info 同步快照需要等待的更早冲突调用（此后不再新增等待目标，避免与后发调用成环）
    const waits: Promise<void>[] = [];
    /** 等待过的更早工具名，供观测样本使用 */
    const waitedFor: string[] = [];
    for (const entry of inFlight) {
      if (entry.seq < seq && scheduleWaitsFor(entry, effect, files)) {
        waits.push(entry.done);
        waitedFor.push(entry.name);
      }
    }
    // info 登记自身结算信号并加入在途表：后续冲突调用会等待本调用的 done
    let settle!: () => void;
    const done = new Promise<void>((resolve) => {
      settle = resolve;
    });
    const self: InFlightToolCall = {
      seq,
      name,
      effect,
      args,
      ...(files !== undefined ? { touchedFiles: files } : {}),
      done,
    };
    inFlight.push(self);
    /** 是否已取得并发槽位；提前取消时不应错误归还槽位 */
    let slotHeld = false;
    /** 实际调用工具执行体的时刻；undefined 表示未启动 */
    let startedAt: number | undefined;
    /** 执行体是否成功返回（失败或取消均为 false） */
    let succeeded = false;
    return waitUnlessAborted(Promise.all(waits), signal)
      .then(() => acquireSlot(signal))
      .then(() => {
        slotHeld = true;
        if (signal?.aborted) throw toolAbortReason(signal);
        startedAt = Date.now();
        return task();
      })
      .then((value) => {
        succeeded = true;
        return value;
      })
      .finally(() => {
        // info 先放行等待者与槽位，再从在途表移除，保证等待者与登记视图一致
        settle();
        const index = inFlight.indexOf(self);
        if (index >= 0) {
          inFlight.splice(index, 1);
        }
        if (slotHeld) releaseSlot();
        if (observe) {
          /** 结束时刻，用于统计执行耗时 */
          const endedAt = Date.now();
          try {
            observe({
              name,
              seq,
              effect,
              fileKeyCount: files?.length ?? 0,
              waitedFor,
              waitedMs: startedAt === undefined ? 0 : Math.max(0, startedAt - queuedAt),
              execMs: startedAt === undefined ? 0 : Math.max(0, endedAt - startedAt),
              status: startedAt === undefined ? 'skipped' : succeeded ? 'completed' : 'failed',
            });
          } catch {
            // info 观测失败不影响工具结果与调度状态
          }
        }
      });
  };

  /** 取本次调用的归一文件键；提取异常或空结果一律按未知文件处理 */
  const resolveNormalizedFiles = (
    name: string,
    input: unknown,
    touchedFiles: IdeToolSafetyMetadata['touchedFiles'],
  ): readonly string[] | undefined => {
    try {
      const raw = touchedFiles === undefined
        ? resolveToolTouchedFiles(name, input, workspaceRoot)
        : touchedFiles(input);
      if (!Array.isArray(raw) || raw.length === 0) return undefined;
      const normalized = raw
        .filter((item): item is string => typeof item === 'string' && item.trim() !== '')
        .map((item) => canonicalizeToolFileKey(item, workspaceRoot))
        .filter((item) => item !== '');
      return normalized.length > 0 ? normalized : undefined;
    } catch {
      return undefined;
    }
  };

  /**
   * 包装单个工具：仅替换 execute 为调度版本，其余字段原样保留
   * @param name 工具注册名（决定 effect 归类）
   * @param tool 原始工具定义
   * @returns 调度包装后的工具定义（无 execute 时原样返回）
   */
  const wrapTool = (name: string, tool: unknown): unknown => {
    const entry = tool as ({ execute?: unknown } & IdeToolSafetyMetadata) | undefined;
    if (!entry || typeof entry.execute !== 'function') {
      return tool;
    }
    const originalExecute = entry.execute as (
      input: unknown,
      options: unknown,
    ) => Promise<unknown>;
    const declaredEffect = entry.effect;
    const touchedFiles = entry.touchedFiles;
    return {
      ...entry,
      execute: (input: unknown, executeOptions: unknown): Promise<unknown> => {
        // info 入参可能在钩子后改写，effect/文件键在真正执行时求值
        const effect = resolveCallEffect(name, declaredEffect, input);
        const files = resolveNormalizedFiles(name, input, touchedFiles);
        const args =
          input && typeof input === 'object'
            ? (input as Record<string, unknown>)
            : {};
        /** AI SDK 的取消信号：排队期间取消时不再执行工具 */
        const signal = readExecuteAbortSignal(executeOptions);
        return runScheduled(
          name,
          effect,
          files,
          args,
          () => originalExecute(input, executeOptions),
          signal,
        );
      },
    };
  };

  return { wrapTool };
}

/**
 * 为 ToolSet 中每个带 execute 的工具包装副作用依赖调度（返回新对象，原字段保留）
 * @param toolSet AI SDK 工具集（buildIdeToolSet 产物）
 * @param options.maxSharedConcurrency 同时执行上限（默认 10）
 * @returns 包装后的 ToolSet（在途登记/限流状态随闭包存活，生命周期同本轮对话）
 */
export function wrapToolsWithConcurrencySchedule(
  toolSet: ToolSet,
  options?: IdeToolConcurrencyOptions,
): ToolSet {
  const { wrapTool } = createIdeConcurrencyScheduler(options);

  // info 逐工具包装：仅替换 execute，其余字段（description/inputSchema/outputSchema 等）原样保留
  const wrapped: Record<string, unknown> = {};
  for (const [name, tool] of Object.entries(toolSet)) {
    wrapped[name] = wrapTool(name, tool);
  }
  return wrapped as ToolSet;
}
