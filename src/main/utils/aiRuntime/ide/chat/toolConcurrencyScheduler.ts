// info toolConcurrencyScheduler — IDE 工具并发调度层（shared/exclusive 两级屏障 + shared 并发限流）
// info 调度语义对齐 oh-my-pi agent-loop 屏障算法 + Async runBatchWithLimit 限流思路：
// info - shared（白名单）：同一轮多个调用并行执行，仅等待前序 exclusive 完成，带并发上限防大批量读打盘
// info - exclusive（默认）：独占运行 —— 启动前等待前序 exclusive 与全部已排队 shared 完成，期间后续工具全部排队
// info - 结果顺序与错误传播不受调度影响：仅重排启动时机，execute 的入参/返回/异常原样透传给 AI SDK
// info - 状态随本轮 ToolSet 包装闭包创建，生命周期与对话轮一致（buildIdeToolSet 每轮重建工具集），跨轮天然隔离无残留
// info - 白名单外工具一律 exclusive（fail-safe：新增工具默认串行，杜绝意外并行副作用）

import type { ToolSet } from 'ai';

/** shared 类工具并发上限（对齐 Async MAX_TOOL_CONCURRENCY：防大批量 Read/Glob 同时打盘） */
export const IDE_MAX_SHARED_TOOL_CONCURRENCY = 10;

/**
 * shared 类工具白名单：可安全并行的只读/观察类工具（名称对齐 buildIdeToolSet 的注册名）
 * 写类/副作用类/交互类工具（write_file/edit_file/run_command/terminal/browser 系/TodoWrite/
 * TaskStop/close_agent/resume_agent/send_input/request_user_input/ask_plan_question/
 * plan_submit_draft 等）不进白名单，走默认 exclusive 串行屏障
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
  // info omp 灰度模式原名主读工具（getAiToolsMode()==='omp' 时替换 IDE 自建 read_file 等）
  'read',
  // info 后台作业观察与后台子任务派发（TaskCreate 立即返回 taskId，子代理后台运行）
  'job_status',
  'TaskList',
  'TaskGet',
  'TaskOutput',
  'TaskCreate',
  'wait_agent',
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
 * 工具并发类别判定：白名单内 shared，其余 exclusive（fail-safe 默认串行）
 * @param name 工具注册名
 * @returns 'shared' 可并行 | 'exclusive' 独占
 */
export function classifyIdeToolConcurrency(
  name: string,
): 'shared' | 'exclusive' {
  return IDE_SHARED_CONCURRENCY_TOOLS.has(name) ? 'shared' : 'exclusive';
}

/**
 * 为 ToolSet 中每个带 execute 的工具包装并发调度（原地语义：返回新对象，原工具描述/schema 等字段保留）
 * @param toolSet AI SDK 工具集（buildIdeToolSet 产物）
 * @param options.maxSharedConcurrency shared 并发上限（默认 10）
 * @returns 包装后的 ToolSet（屏障/限流状态随闭包存活，生命周期同本轮对话）
 */
export function wrapToolsWithConcurrencySchedule(
  toolSet: ToolSet,
  options?: { maxSharedConcurrency?: number },
): ToolSet {
  const limit = options?.maxSharedConcurrency ?? IDE_MAX_SHARED_TOOL_CONCURRENCY;

  // info 屏障状态：tailExclusive 为最后一个 exclusive 的完成信号；sharedTails 为其后排队的 shared 完成信号
  let tailExclusive: Promise<void> = Promise.resolve();
  let sharedTails: Promise<void>[] = [];

  // info shared 限流信号量状态：可用槽位计数 + 满载时的等待队列
  let slots = limit;
  const slotWaiters: Array<() => void> = [];

  /** 获取 shared 槽位（满载时排队等待移交） */
  const acquireSlot = async (): Promise<void> => {
    if (slots > 0) {
      slots -= 1;
      return;
    }
    // info 等待唤醒：槽位由 releaseSlot 直接移交（不先增再减），恢复后无需自减，避免唤醒间隙被新调用抢占造成瞬时超额
    await new Promise<void>((resolve) => slotWaiters.push(resolve));
  };

  /** 释放 shared 槽位（有等待者时直接移交槽位，否则归还计数） */
  const releaseSlot = (): void => {
    const next = slotWaiters.shift();
    if (next) {
      next();
      return;
    }
    slots += 1;
  };

  /**
   * 按屏障语义调度一次工具执行
   * @param exclusive 是否独占（exclusive 等待前序 exclusive + 全部已排队 shared；shared 仅等前序 exclusive）
   * @param task 实际执行体（原工具 execute）
   * @returns 工具执行结果 Promise（错误原样传播给 AI SDK）
   */
  const runScheduled = (
    exclusive: boolean,
    task: () => Promise<unknown>,
  ): Promise<unknown> => {
    // info 屏障门：shared 只等前序 exclusive；exclusive 等前序 exclusive + 全部已排队 shared
    const gate = exclusive
      ? Promise.all([tailExclusive, ...sharedTails])
      : tailExclusive;
    // info 本任务的完成信号：exclusive 成为新屏障，shared 进入排队清单供后续 exclusive 等待
    let releaseGate!: () => void;
    const gateDone = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    if (exclusive) {
      tailExclusive = gateDone;
      sharedTails = [];
    } else {
      sharedTails.push(gateDone);
    }
    return gate
      .then(() => (exclusive ? task() : acquireSlot().then(task)))
      .finally(() => {
        releaseGate();
        if (!exclusive) {
          releaseSlot();
        }
      });
  };

  // info 逐工具包装：仅替换 execute，其余字段（description/inputSchema/outputSchema 等）原样保留
  const wrapped: Record<string, unknown> = {};
  for (const [name, tool] of Object.entries(toolSet)) {
    const entry = tool as { execute?: unknown } | undefined;
    if (!entry || typeof entry.execute !== 'function') {
      wrapped[name] = tool;
      continue;
    }
    const originalExecute = entry.execute as (
      input: unknown,
      options: unknown,
    ) => Promise<unknown>;
    const exclusive = classifyIdeToolConcurrency(name) === 'exclusive';
    wrapped[name] = {
      ...tool,
      execute: (input: unknown, options: unknown): Promise<unknown> =>
        runScheduled(exclusive, () => originalExecute(input, options)),
    };
  }
  return wrapped as ToolSet;
}
