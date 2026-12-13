/**
 * subAgentCore — 子 agent 任务注册表纯核心（洋葱圈 Core 层）
 * 子 agent 任务工具族（TaskCreate/TaskList/TaskGet/TaskOutput/TaskStop）的
 * 状态机语义：running → completed | failed | stopped。
 * 纯逻辑无 IO：执行器由 Service 层注入。
 */

import type { SubagentProviderPin } from './subagentProviderPinCore';
import type { SubagentRetryState } from './subagentStatusCore';

/** 子 agent 任务状态（waiting_input：提问门挂起，面板卡片即时切换） */
export type SubAgentTaskStatus =
  | 'running'
  | 'waiting_input'
  | 'completed'
  | 'failed'
  | 'stopped';

/** 可终态迁移的活跃态集合（finish/stopThread/恢复收敛共用） */
const ACTIVE_STATUSES: readonly SubAgentTaskStatus[] = ['running', 'waiting_input'];

/** 已结算任务每线程默认保留上限（防长会话内存无界增长） */
const DEFAULT_MAX_SETTLED_TASKS = 64;

/** 子 agent 任务（注册表条目） */
export interface SubAgentTask {
  /** 任务 id（ta-<seq>） */
  id: string;
  /** 派发 prompt */
  prompt: string;
  /** 委派目标定义名（subagentType；resume 重派时回传，恢复定义提示/记忆/只读 profile） */
  subagentType?: string;
  /** 按调用指定模型条目 id（resume 重派时回传；缺省沿用代理常规路由） */
  model?: string;
  /** 创建该任务的 TaskCreate 工具调用 id（渲染层卡片锚定到创建它的消息；旧数据缺省为空串语义） */
  parentToolCallId?: string;
  /** 当前状态 */
  status: SubAgentTaskStatus;
  /** 结果文本（终态回填） */
  result?: string;
  /** 结构化输出（定义声明 output 或调用方传入 outputSchema 且最终文本可解析时回填） */
  structuredResult?: unknown;
  /** 调用方传入的输出 schema（优先于代理定义自带 output） */
  outputSchema?: Record<string, unknown>;
  /** 输出 schema 模式：strict 校验失败回退 permissive */
  schemaMode?: 'strict' | 'permissive';
  /** 严格模式校验失败并回退宽松模式 */
  schemaFallback?: boolean;
  /** 创建时间 */
  createdAt: number;
  /** 最近活动时间（live 增量/终态回填时刷新） */
  updatedAt?: number;
  /** 终态时间 */
  finishedAt?: number;
  /** 子 agent 自身对话骨架（初始 user 任务 + 各轮 assistant 纯文本输出） */
  messages?: Array<{ role: 'user' | 'assistant'; content: string }>;
  /** 实时 thinking 流（快照 live 透传；尾部截断由快照层负责） */
  liveThinking?: string;
  /** 实时正文流（纯文本 delta 累积） */
  liveOutput?: string;
  /** 过程轨迹（文本 + <tool_call>/<tool_result> legacy 标记；运行中供抽屉活动块流式渲染，终态后为回放存档并随持久化恢复） */
  liveAssistantContent?: string;
  /** 本轮 token 用量（用量面板含子代理消耗的数据源） */
  usage?: {
    inputTokens: number;
    outputTokens: number;
    totalTokens?: number;
    cacheReadTokens?: number;
    cacheWriteTokens?: number;
    /** 占用上下文 token（父线程按占用做预算的消费值） */
    contextTokens?: number;
    /** 计费 token 总量（成本展示；不参与占用预算） */
    billableTokens?: number;
  };
  /** 运行期输入队列（send_input 注入的待续跑消息；进程内存态，快照剥离不持久化） */
  queuedInputs?: string[];
  /** keep-alive worker（workpool）：轮末无输入时驻留等待下一批，而非终态 */
  keepAlive?: boolean;
  /** 用量归因：步骤图任务写 step，普通委派缺省 subagent */
  usagePurpose?: 'subagent' | 'step';
  /** 只读会话标记（策略层派发时写入；随快照持久化，供查询工具与渲染层数据面） */
  readOnly?: boolean;
  /** 运行期完成度自评（0–100；周期探测回填，进程内存态，快照剥离不持久化） */
  completionPercent?: number;
  /** 执行上下文（Service 层持有：AbortController 等，Core 不解读） */
  runtime?: unknown;
  /** worker 线程归属（worker 执行任务时记录；进程内路径缺省） */
  workerId?: string;
  /** 账户池归属（配置池时记录；用于配额对账与观测） */
  accountPoolId?: string;
  /** 账户池选中的账户 id */
  accountPoolAccountId?: string;
  /** 上游 provider 钉住记录（续跑/worker 路径据此禁止跨 provider 静默切换） */
  providerPin?: SubagentProviderPin;
  /** 任务所属线程（终态投递路由键；旧快照缺失时按线程表反查） */
  threadId?: string;
  /** 派发该任务的父代理 id（顶层会话缺省；终态消息优先回投父代理） */
  spawnerAgentId?: string;
  /** 不投递完成通知（步骤图子任务由步骤报告覆盖，避免重复） */
  suppressCompletionNotice?: boolean;
  /** 完成通知已投递/已由等待者消费（随快照持久化，重启后不重复） */
  completionDelivered?: boolean;
  /** 自动重试进行态（进程内存态，快照剥离；运行行展示数据源） */
  retry?: SubagentRetryState;
}

/** 子任务展示标题：取 prompt 首行截断，空则回退委派定义名/通用名（防止拼接上下文混入卡片标题） */
export function subAgentTaskTitle(
  task: Pick<SubAgentTask, 'prompt' | 'subagentType'>,
): string {
  const first =
    String(task.prompt ?? '')
      .replace(/\r/g, '')
      .split('\n')[0]
      ?.trim() ?? '';
  if (first) {
    return first.length > 60 ? `${first.slice(0, 60)}…` : first;
  }
  return task.subagentType?.trim() || 'Agent';
}

/** 创建子 agent 任务条目 */
export function createSubAgentTask(seq: number, prompt: string, runtime?: unknown): SubAgentTask {
  return {
    id: `ta-${seq}`,
    prompt,
    status: 'running',
    createdAt: Date.now(),
    messages: [
      { role: 'user', content: prompt },
    ],
    liveThinking: '',
    liveOutput: '',
    liveAssistantContent: '',
    queuedInputs: [],
    runtime,
  };
}

/** 子 agent 任务注册表形状（threadId → 任务列表） */
export type SubAgentRegistry = {
  /** 派发新任务（返回任务条目） */
  create(threadId: string, prompt: string, runtime?: unknown): SubAgentTask;
  /** 读取某线程全部任务 */
  list(threadId: string): SubAgentTask[];
  /** 按 id 读取任务（跨线程查找；找不到返回 undefined） */
  get(taskId: string): SubAgentTask | undefined;
  /** 终态回填（仅 running 可迁移；返回是否迁移成功） */
  finish(taskId: string, status: 'completed' | 'failed' | 'stopped', result?: string): boolean;
  /** 轨迹追加：live 三字段增量累积（thinking/text/tool 标记），供快照 live 透传 */
  appendLive(
    taskId: string,
    patch: { thinking?: string; output?: string; assistant?: string },
  ): void;
  /** 轨迹回填：本轮 assistant 纯文本输出追加进子 agent 自身 messages 骨架 */
  appendAssistantMessage(taskId: string, content: string): void;
  /** live 段清空（终态收敛：快照不再携带流式文本） */
  clearLive(taskId: string): void;
  /** 终止某线程全部 running 任务（线程删除/主对话中止联动；返回被终止任务，Service 层对其 runtime abort） */
  stopThread(threadId: string, result: string): SubAgentTask[];
  /** 等待用户输入标记（提问门挂起/解除；仅活跃态间迁移，不动终态） */
  markWaiting(taskId: string, waiting: boolean): void;
  /** 排队输入（send_input 注入；仅 running 任务受理，返回受理结果说明） */
  queueInput(taskId: string, message: string): { ok: boolean; error?: string };
  /** 取空输入队列（续跑轮消费；返回排队消息列表） */
  drainQueuedInputs(taskId: string): string[];
  /** 只读查看输入队列（interrupt 中断判定用，不清空） */
  peekQueuedInputs(taskId: string): string[];
  /** 续跑轮 user 消息入对话骨架（TaskOutput/快照回放可见） */
  appendUserMessages(taskId: string, texts: string[]): void;
  /** 回填完成度自评（0–100；仅活跃任务受理，刷新活动时间） */
  setCompletion(taskId: string, percent: number): void;
  /** 标记 keep-alive worker（workpool 用；仅活跃任务受理） */
  setKeepAlive(taskId: string, keepAlive: boolean): void;
  /**
   * 是否为驻留等待下一批输入的 keepAlive worker（workpool 空闲 worker）。
   * 驻留态不承载在跑轮次，不阻塞主线程队列出队；有排队输入或在等轮结果时不算驻留。
   */
  isParkedWorker(taskId: string): boolean;
  /** 压入一轮产出结果（workpool 收集；无等待者则入队） */
  pushRoundResult(
    taskId: string,
    result: { text: string; aborted?: boolean; error?: string },
  ): void;
  /** 取下一轮产出结果（已入队立即返回；否则等待，signal 中止时返回 aborted） */
  nextRoundResult(
    taskId: string,
    signal: AbortSignal,
  ): Promise<{ text: string; aborted?: boolean; error?: string }>;
  /** 等待下一批输入（无则阻塞；任务非活跃/signal 中止时返回空数组） */
  waitForInput(taskId: string, signal: AbortSignal): Promise<string[]>;
  /**
   * 等待任务进入可唤醒状态（终态或 waiting_input）。
   * 已处于可唤醒状态时立即返回；signal 中止/任务不存在时返回 undefined。
   */
  waitForSettlement(
    taskId: string,
    signal?: AbortSignal,
  ): Promise<SubAgentTaskStatus | undefined>;
  /** 移除某线程全部任务条目（线程删除联动；持久化随快照重写自然清理） */
  removeThread(threadId: string): void;
  /** 导出全部任务（持久化用；剥离 runtime 执行上下文） */
  snapshot(): Record<string, SubAgentTask[]>;
  /** 从持久化数据恢复任务表（重启恢复；seq 续号避免新任务 id 冲突） */
  restore(data: Record<string, SubAgentTask[]>): void;
  /** 订阅线程任务结算事件（终态/等待输入/移除时唤醒等待方） */
  subscribeSettlement(threadId: string, listener: () => void): () => void;
  /** 标记完成通知已投递（随快照持久化，重启后不再重复投递） */
  markCompletionDelivered(taskId: string): void;
  /** 写入/清除自动重试进行态（仅活跃任务受理；null 清除） */
  setRetry(taskId: string, retry: SubagentRetryState | null): void;
}

/** 注册表选项（终态回调：worker 租约等外部资源随任务收敛释放） */
export interface SubAgentRegistryOptions {
  /** 任务进入终态/被移除时回调（taskId 与最终状态） */
  onTaskSettled?: (taskId: string, status: SubAgentTaskStatus | undefined) => void;
  /**
   * 任务进入可唤醒终态时回调（完成通知投递数据源）。
   * hasSettlementWaiter 为真表示已有等待者直接消费结果，自动投递需跳过。
   */
  onTaskCompleted?: (task: SubAgentTask, hasSettlementWaiter: boolean) => void;
  /** 每线程已结算任务内存保留上限（缺省 64；<=0 关闭上限） */
  maxSettledTasks?: number;
}

/** 创建注册表（模块级单例由 Service 层持有） */
export function createSubAgentRegistry(options?: SubAgentRegistryOptions): SubAgentRegistry {
  /** 终态外部资源收敛回调 */
  const onTaskSettled = options?.onTaskSettled;
  /** 完成通知投递回调 */
  const onTaskCompleted = options?.onTaskCompleted;
  /** 已结算任务保留上限（<=0 关闭） */
  const maxSettledTasks = options?.maxSettledTasks ?? DEFAULT_MAX_SETTLED_TASKS;
  const byThread = new Map<string, SubAgentTask[]>();
  let seq = 0;
  // info 线程结算事件订阅者（完成事件直接唤醒等待方，不再依赖轮询）
  const settlementListeners = new Map<string, Set<() => void>>();
  // info workpool：轮产出结果队列与等待者（无等待者时入队，等待者优先直接派发）
  type RoundResult = { text: string; aborted?: boolean; error?: string };
  const roundResults = new Map<string, RoundResult[]>();
  const roundWaiters = new Map<string, Array<(result: RoundResult) => void>>();
  // info workpool：等待下一批输入的唤醒者（keepAlive 空闲 worker）
  const inputWaiters = new Map<string, Array<(texts: string[]) => void>>();
  // info wait_agent：任务结算/等待输入的悬挂唤醒者（事件驱动，替代 1s 轮询）
  const settlementWaiters = new Map<
    string,
    Array<{
      resolve: (status: SubAgentTaskStatus | undefined) => void;
      signal?: AbortSignal;
      onAbort?: () => void;
    }>
  >();

  /** 唤醒等待输入者（投递已入队的输入；无等待者时无操作） */
  const wakeInputWaiters = (taskId: string): void => {
    const waiters = inputWaiters.get(taskId);
    if (!waiters || waiters.length === 0) {
      return;
    }
    const task = byThreadGet(taskId);
    const drained = task?.queuedInputs ?? [];
    if (drained.length === 0) {
      return;
    }
    task!.queuedInputs = [];
    inputWaiters.delete(taskId);
    for (const resolve of waiters.splice(0)) {
      resolve(drained);
    }
  };

  /** 释放全部输入等待者（任务终止时解除阻塞，返回空数组） */
  const releaseInputWaiters = (taskId: string): void => {
    const waiters = inputWaiters.get(taskId);
    if (!waiters) {
      return;
    }
    inputWaiters.delete(taskId);
    for (const resolve of waiters.splice(0)) {
      resolve([]);
    }
  };

  /** 释放全部轮结果等待者（任务终止时解除阻塞，标记 aborted） */
  const releaseRoundWaiters = (taskId: string): void => {
    const waiters = roundWaiters.get(taskId);
    if (!waiters) {
      return;
    }
    roundWaiters.delete(taskId);
    for (const resolve of waiters.splice(0)) {
      resolve({ text: '', aborted: true });
    }
  };

  /** 释放某任务的全部结算等待者（终态/等待输入/移除时统一唤醒） */
  const resolveSettlementWaiters = (
    taskId: string,
    status: SubAgentTaskStatus | undefined,
  ): void => {
    const waiters = settlementWaiters.get(taskId);
    if (!waiters) {
      return;
    }
    settlementWaiters.delete(taskId);
    for (const waiter of waiters) {
      if (waiter.signal && waiter.onAbort) {
        waiter.signal.removeEventListener('abort', waiter.onAbort);
      }
      waiter.resolve(status);
    }
  };

  /** 跨线程按 id 查任务（内部复用） */
  const byThreadGet = (taskId: string): SubAgentTask | undefined => {
    for (const list of byThread.values()) {
      const found = list.find((t) => t.id === taskId);
      if (found) {
        return found;
      }
    }
    return undefined;
  };

  /** 按任务 id 反查所属线程（旧快照无 threadId 字段时兜底） */
  const threadIdOf = (taskId: string): string | undefined => {
    for (const [threadId, list] of byThread) {
      if (list.some((task) => task.id === taskId)) {
        return threadId;
      }
    }
    return undefined;
  };

  /** 淘汰超出上限的最旧已结算任务（活跃任务及其派发者受保护） */
  const enforceSettledCap = (threadId: string | undefined): void => {
    if (!threadId || maxSettledTasks <= 0) {
      return;
    }
    const list = byThread.get(threadId);
    if (!list) {
      return;
    }
    // info 活跃任务及其派发者不淘汰（子代理树仍按 id 反查父任务）
    const protectedIds = new Set<string>();
    for (const task of list) {
      if (!ACTIVE_STATUSES.includes(task.status)) {
        continue;
      }
      protectedIds.add(task.id);
      if (task.spawnerAgentId) {
        protectedIds.add(task.spawnerAgentId);
      }
    }
    const settled = list
      .filter((task) => !ACTIVE_STATUSES.includes(task.status) && !protectedIds.has(task.id))
      .sort((left, right) => (left.finishedAt ?? left.createdAt) - (right.finishedAt ?? right.createdAt));
    const excess = settled.length - maxSettledTasks;
    if (excess <= 0) {
      return;
    }
    const removed = new Set(settled.slice(0, excess).map((task) => task.id));
    byThread.set(threadId, list.filter((task) => !removed.has(task.id)));
    // info 淘汰同时清空该任务残留等待队列（终态任务不应再有等待者）
    for (const taskId of removed) {
      roundResults.delete(taskId);
      roundWaiters.delete(taskId);
      inputWaiters.delete(taskId);
      settlementWaiters.delete(taskId);
    }
  };

  /** 通知线程结算事件订阅者（完成事件即时唤醒） */
  const notifySettlement = (threadId: string | undefined): void => {
    if (!threadId) {
      return;
    }
    for (const listener of [...(settlementListeners.get(threadId) ?? [])]) {
      try {
        listener();
      } catch {
        // info 单个订阅者异常不影响其余等待方
      }
    }
  };

  /** 判定任务当前是否有结算等待者（有则结果由等待者直接消费） */
  const hasSettlementWaiter = (taskId: string): boolean =>
    (settlementWaiters.get(taskId)?.length ?? 0) > 0;

  const registry: SubAgentRegistry = {
    create(threadId, prompt, runtime) {
      seq += 1;
      const task = createSubAgentTask(seq, prompt, runtime);
      task.threadId = threadId;
      let list = byThread.get(threadId);
      if (!list) {
        list = [];
        byThread.set(threadId, list);
      }
      list.push(task);
      return task;
    },
    list: (threadId) => byThread.get(threadId) ?? [],
    get(taskId) {
      for (const list of byThread.values()) {
        const found = list.find((t) => t.id === taskId);
        if (found) {
          return found;
        }
      }
      return undefined;
    },
    finish(taskId, status, result) {
      const task = registry.get(taskId);
      if (!task || !ACTIVE_STATUSES.includes(task.status)) {
        return false;
      }
      // info 入终态前固定等待者事实：完成通知据此跳过已由等待者消费的结果
      const waiterConsumed = hasSettlementWaiter(taskId);
      task.status = status;
      task.result = result;
      task.finishedAt = Date.now();
      task.updatedAt = task.finishedAt;
      // info 终态清除自动重试态（运行行只展示进行中的重试）
      delete task.retry;
      // info 终态：解除 keepAlive worker 的输入/轮结果等待（池不再挂起）
      releaseInputWaiters(taskId);
      releaseRoundWaiters(taskId);
      resolveSettlementWaiters(taskId, status);
      onTaskSettled?.(taskId, status);
      const taskThreadId = task.threadId ?? threadIdOf(taskId);
      notifySettlement(taskThreadId);
      onTaskCompleted?.(task, waiterConsumed);
      // info 超出内存上限的最旧已结算任务在此淘汰（活跃任务树不受影响）
      enforceSettledCap(taskThreadId);
      return true;
    },
    appendLive(taskId, patch) {
      const task = registry.get(taskId);
      if (!task) {
        return;
      }
      // info 活动即刷新时间戳（runtime.updatedAt = Date.now()；快照/抽屉排序依据）
      task.updatedAt = Date.now();
      if (patch.thinking) {
        task.liveThinking = (task.liveThinking ?? '') + patch.thinking;
      }
      if (patch.output) {
        task.liveOutput = (task.liveOutput ?? '') + patch.output;
      }
      if (patch.assistant) {
        task.liveAssistantContent = (task.liveAssistantContent ?? '') + patch.assistant;
      }
    },
    appendAssistantMessage(taskId, content) {
      const task = registry.get(taskId);
      if (!task || !content) {
        return;
      }
      task.messages = task.messages ?? [];
      task.messages.push({ role: 'assistant', content });
    },
    clearLive(taskId) {
      const task = registry.get(taskId);
      if (!task) {
        return;
      }
      task.liveThinking = '';
      task.liveOutput = '';
      task.liveAssistantContent = '';
    },
    stopThread(threadId, result) {
      const list = byThread.get(threadId) ?? [];
      const stopped: SubAgentTask[] = [];
      for (const task of list) {
        if (ACTIVE_STATUSES.includes(task.status)) {
          const waiterConsumed = hasSettlementWaiter(task.id);
          task.status = 'stopped';
          task.result = result;
          task.finishedAt = Date.now();
          task.updatedAt = task.finishedAt;
          delete task.retry;
          releaseInputWaiters(task.id);
          releaseRoundWaiters(task.id);
          resolveSettlementWaiters(task.id, 'stopped');
          onTaskSettled?.(task.id, 'stopped');
          onTaskCompleted?.(task, waiterConsumed);
          stopped.push(task);
        }
      }
      notifySettlement(threadId);
      enforceSettledCap(threadId);
      return stopped;
    },
    markWaiting(taskId, waiting) {
      const task = registry.get(taskId);
      if (!task) {
        return;
      }
      // info 仅活跃态间双向迁移：running ↔ waiting_input；终态不可逆
      if (waiting && task.status === 'running') {
        task.status = 'waiting_input';
        task.updatedAt = Date.now();
        resolveSettlementWaiters(task.id, 'waiting_input');
        notifySettlement(task.threadId ?? threadIdOf(task.id));
      } else if (!waiting && task.status === 'waiting_input') {
        task.status = 'running';
        task.updatedAt = Date.now();
      }
    },
    removeThread(threadId) {
      for (const task of byThread.get(threadId) ?? []) {
        releaseInputWaiters(task.id);
        releaseRoundWaiters(task.id);
        resolveSettlementWaiters(task.id, undefined);
        roundResults.delete(task.id);
        onTaskSettled?.(task.id, undefined);
      }
      byThread.delete(threadId);
      notifySettlement(threadId);
    },
    queueInput(taskId, message) {
      const task = registry.get(taskId);
      const text = message.trim();
      if (!text) {
        return { ok: false, error: 'Message is required.' };
      }
      if (!task) {
        return { ok: false, error: `task not found (${taskId})` };
      }
      // info 仅 running 受理：终态任务由 resume_agent 重派负责（职责分离，Agent is closed 分支）
      if (task.status !== 'running') {
        return { ok: false, error: `task ${taskId} 已结束（${task.status}），续写请用 resume_agent` };
      }
      task.queuedInputs = task.queuedInputs ?? [];
      task.queuedInputs.push(text);
      task.updatedAt = Date.now();
      // info 唤醒等待下一批输入的 keepAlive worker（workpool 派发即续跑）
      wakeInputWaiters(taskId);
      return { ok: true };
    },
    drainQueuedInputs(taskId) {
      const task = registry.get(taskId);
      if (!task) {
        return [];
      }
      // info 取空语义（splice 原子性）：每条排队消息只消费一次，重复 drain 返回空集
      const drained = task.queuedInputs ?? [];
      task.queuedInputs = [];
      return drained;
    },
    peekQueuedInputs(taskId) {
      const task = registry.get(taskId);
      if (!task) {
        return [];
      }
      return [...(task.queuedInputs ?? [])];
    },
    appendUserMessages(taskId, texts) {
      const task = registry.get(taskId);
      if (!task || texts.length === 0) {
        return;
      }
      task.messages = task.messages ?? [];
      for (const text of texts) {
        task.messages.push({ role: 'user', content: text });
      }
      task.updatedAt = Date.now();
    },
    setCompletion(taskId, percent) {
      const task = registry.get(taskId);
      if (!task || !ACTIVE_STATUSES.includes(task.status)) {
        return;
      }
      // info 完成度钳制到 0–100 整数（探测解析已钳制，此处兜底防越界写入）
      task.completionPercent = Math.min(100, Math.max(0, Math.round(percent)));
      task.updatedAt = Date.now();
    },
    setKeepAlive(taskId, keepAlive) {
      const task = registry.get(taskId);
      if (!task || !ACTIVE_STATUSES.includes(task.status)) {
        return;
      }
      task.keepAlive = keepAlive;
    },
    isParkedWorker(taskId) {
      const task = registry.get(taskId);
      // info 仅驻留态 keepAlive worker 成立：running 且无在跑批次、无排队输入，正在等下一批输入
      if (!task || task.status !== 'running' || task.keepAlive !== true) {
        return false;
      }
      if ((task.queuedInputs?.length ?? 0) > 0) {
        return false;
      }
      if ((roundWaiters.get(taskId)?.length ?? 0) > 0) {
        return false;
      }
      if ((roundResults.get(taskId)?.length ?? 0) > 0) {
        return false;
      }
      return (inputWaiters.get(taskId)?.length ?? 0) > 0;
    },
    pushRoundResult(taskId, result) {
      // info 有等待者直接派发（池正 await 该轮）；否则入队待取
      const waiters = roundWaiters.get(taskId);
      if (waiters && waiters.length > 0) {
        const resolve = waiters.shift();
        roundWaiters.set(taskId, waiters);
        resolve?.(result);
        return;
      }
      const queue = roundResults.get(taskId) ?? [];
      queue.push(result);
      roundResults.set(taskId, queue);
    },
    async nextRoundResult(taskId, signal) {
      const queue = roundResults.get(taskId);
      if (queue && queue.length > 0) {
        const result = queue.shift();
        roundResults.set(taskId, queue);
        if (result) {
          return result;
        }
      }
      if (signal.aborted) {
        return { text: '', aborted: true };
      }
      return await new Promise<RoundResult>((resolve) => {
        const waiters = roundWaiters.get(taskId) ?? [];
        const onAbort = (): void => {
          const current = roundWaiters.get(taskId) ?? [];
          const index = current.indexOf(wrapped);
          if (index !== -1) {
            current.splice(index, 1);
          }
          resolve({ text: '', aborted: true });
        };
        const wrapped = (result: RoundResult): void => {
          signal.removeEventListener('abort', onAbort);
          resolve(result);
        };
        waiters.push(wrapped);
        roundWaiters.set(taskId, waiters);
        signal.addEventListener('abort', onAbort, { once: true });
      });
    },
    async waitForInput(taskId, signal) {
      const task = registry.get(taskId);
      if (!task) {
        return [];
      }
      const queued = registry.drainQueuedInputs(taskId);
      if (queued.length > 0) {
        return queued;
      }
      if (!ACTIVE_STATUSES.includes(task.status) || signal.aborted) {
        return [];
      }
      return await new Promise<string[]>((resolve) => {
        const waiters = inputWaiters.get(taskId) ?? [];
        const onAbort = (): void => {
          const current = inputWaiters.get(taskId) ?? [];
          const index = current.indexOf(wrapped);
          if (index !== -1) {
            current.splice(index, 1);
          }
          resolve([]);
        };
        const wrapped = (texts: string[]): void => {
          signal.removeEventListener('abort', onAbort);
          resolve(texts);
        };
        waiters.push(wrapped);
        inputWaiters.set(taskId, waiters);
        signal.addEventListener('abort', onAbort, { once: true });
        // info 竞态兜底：注册后立即复查队列（注册前到达的输入不丢）
        if ((task.queuedInputs?.length ?? 0) > 0) {
          onAbort();
          wakeInputWaiters(taskId);
        }
      });
    },
    async waitForSettlement(
      taskId: string,
      signal?: AbortSignal,
    ): Promise<SubAgentTaskStatus | undefined> {
      const task = registry.get(taskId);
      if (!task) {
        return undefined;
      }
      if (task.status !== 'running') {
        return task.status;
      }
      if (signal?.aborted) {
        return undefined;
      }
      return await new Promise<SubAgentTaskStatus | undefined>((resolve) => {
        const waiter = {
          resolve,
          signal,
          onAbort: undefined as (() => void) | undefined,
        };
        if (signal) {
          waiter.onAbort = () => {
            const waiters = settlementWaiters.get(taskId);
            if (!waiters) {
              return;
            }
            const index = waiters.indexOf(waiter);
            if (index !== -1) {
              waiters.splice(index, 1);
            }
            if (waiters.length === 0) {
              settlementWaiters.delete(taskId);
            }
            resolve(undefined);
          };
          signal.addEventListener('abort', waiter.onAbort, { once: true });
        }
        const waiters = settlementWaiters.get(taskId) ?? [];
        waiters.push(waiter);
        settlementWaiters.set(taskId, waiters);
        // info 竞态兜底：注册后复查状态（注册前已完成/进入等待输入不丢）
        const current = registry.get(taskId);
        if (!current || current.status !== 'running') {
          const index = waiters.indexOf(waiter);
          if (index !== -1) {
            waiters.splice(index, 1);
          }
          if (waiters.length === 0) {
            settlementWaiters.delete(taskId);
          }
          if (signal && waiter.onAbort) {
            signal.removeEventListener('abort', waiter.onAbort);
          }
          resolve(current?.status);
        }
      });
    },
    snapshot() {
      const out: Record<string, SubAgentTask[]> = {};
      for (const [threadId, list] of byThread) {
        // info 剥离 runtime 执行上下文（AbortController 不可序列化）、流式 thinking/output
        // info 与 queuedInputs（进程内存态排队消息，重启无续跑主体，随任务归档语义不落盘）；
        // info liveAssistantContent 为终态轨迹存档（legacy 工具标记），持久化供重启后回放
        out[threadId] = list.map((task) => {
          const {
            runtime: _runtime,
            liveThinking: _lt,
            liveOutput: _lo,
            queuedInputs: _qi,
            completionPercent: _cp,
            keepAlive: _ka,
            retry: _retry,
            // info worker 归属为进程内运行时态，重启后无意义，不落盘
            workerId: _wid,
            ...rest
          } = task;
          void _runtime;
          void _lt;
          void _lo;
          void _qi;
          void _cp;
          void _ka;
          void _retry;
          void _wid;
          return { ...rest };
        });
      }
      return out;
    },
    restore(data) {
      if (!data || typeof data !== 'object') {
        return;
      }
      for (const [threadId, list] of Object.entries(data)) {
        if (!Array.isArray(list) || list.length === 0) {
          continue;
        }
        // info 重启恢复的任务统一收敛为终态（进程已不在，不可能仍在运行/等待）；
        // info liveAssistantContent 为轨迹存档，随持久化数据恢复供抽屉回放
        const restored = list.map((t) => ({
          ...t,
          status:
            t.status === 'running' || t.status === 'waiting_input'
              ? ('failed' as const)
              : t.status,
          ...(t.status === 'running' || t.status === 'waiting_input'
            ? { result: '应用重启导致任务中断' }
            : {}),
          liveThinking: '',
          liveOutput: '',
        }));
        byThread.set(threadId, restored);
        const maxSeq = restored.reduce((m, t) => Math.max(m, Number(t.id.replace(/^ta-/, '')) || 0), 0);
        if (maxSeq > seq) {
          seq = maxSeq;
        }
        // info 恢复后同样执行内存上限（防持久化历史把内存撑大）
        enforceSettledCap(threadId);
      }
    },
    subscribeSettlement(threadId, listener) {
      let listeners = settlementListeners.get(threadId);
      if (!listeners) {
        listeners = new Set();
        settlementListeners.set(threadId, listeners);
      }
      listeners.add(listener);
      return () => {
        const current = settlementListeners.get(threadId);
        if (!current) {
          return;
        }
        current.delete(listener);
        if (current.size === 0) {
          settlementListeners.delete(threadId);
        }
      };
    },
    markCompletionDelivered(taskId) {
      const task = registry.get(taskId);
      if (task) {
        task.completionDelivered = true;
      }
    },
    setRetry(taskId, retry) {
      const task = registry.get(taskId);
      if (!task || !ACTIVE_STATUSES.includes(task.status)) {
        return;
      }
      // info 重试态为运行时态：写入快照副本，清除即删除字段
      if (retry) {
        task.retry = { ...retry };
      } else {
        delete task.retry;
      }
      task.updatedAt = Date.now();
    },
  };
  return registry;
}

/** 续跑子代理分组：父 task 工具调用 id → 活跃/被中断子代理 id 列表 */
export type ContinuingSubagents = Readonly<Record<string, readonly string[]>>;

/**
 * 从持久化快照收集仍活跃（running / waiting_input）且挂指定父调用的子代理。
 * 仅用于恢复期生成「已中断、勿重复派发」通知；不承诺任务真正复活。
 *
 * @param raw 持久化快照（threadId → 任务列表）
 * @param threadId 线程 id
 * @param callIds 需匹配的父 task 工具调用 id（缺省返回全部活跃任务分组）
 */
export function collectContinuingSubagents(
  raw: Record<string, readonly SubAgentTask[]> | undefined,
  threadId: string,
  callIds?: readonly string[],
): ContinuingSubagents {
  const tasks = raw?.[threadId] ?? [];
  const callIdFilter = callIds ? new Set(callIds) : undefined;
  const grouped: Record<string, string[]> = {};
  for (const task of tasks) {
    if (task.status !== 'running' && task.status !== 'waiting_input') {
      continue;
    }
    const parent = task.parentToolCallId?.trim();
    if (!parent) {
      continue;
    }
    if (callIdFilter && !callIdFilter.has(parent)) {
      continue;
    }
    const bucket = grouped[parent];
    if (bucket) {
      if (!bucket.includes(task.id)) {
        bucket.push(task.id);
      }
    } else {
      grouped[parent] = [task.id];
    }
  }
  return grouped;
}

/**
 * 提取子代理全部 assistant 轮产出（跨轮/跨 yield 产出统一口径的唯一出口）
 * @param messages 子代理对话骨架
 */
export function listSubagentAssistantOutputs(
  messages: Array<{ role: 'user' | 'assistant'; content: string }> | undefined,
): string[] {
  return (messages ?? [])
    .filter((m) => m.role === 'assistant' && m.content.trim())
    .map((m) => m.content);
}

/**
 * 子代理最终报告口径：全部 assistant 轮产出 join（完成通知与读取两侧同源）
 * @param messages 子代理对话骨架
 * @param fallback 无 assistant 产出时的回退文本（终态结果等）
 */
export function buildSubagentFinalReport(
  messages: Array<{ role: 'user' | 'assistant'; content: string }> | undefined,
  fallback?: string,
): string {
  const joined = listSubagentAssistantOutputs(messages).join('\n\n');
  return joined || (fallback ?? '').trim();
}

/** 任务状态视图（工具出参形状；runtime 不外泄） */
export type SubAgentTaskView = {
  id: string;
  status: SubAgentTaskStatus;
  prompt: string;
  /** 委派目标定义名（subagentType 委派时存在） */
  subagentType?: string;
  /** 只读会话标记（只读聚焦会话任务为 true） */
  readOnly?: boolean;
  result?: string;
  /** 结构化输出（定义声明 output 或调用方 schema 且解析成功时存在） */
  structuredResult?: unknown;
  /** 输出 schema 模式 */
  schemaMode?: 'strict' | 'permissive';
  /** 严格模式校验失败并回退宽松模式 */
  schemaFallback?: boolean;
  createdAt: number;
  updatedAt?: number;
  finishedAt?: number;
  /** token 用量（用量面板与成本核算数据源） */
  usage?: {
    inputTokens: number;
    outputTokens: number;
    totalTokens?: number;
    cacheReadTokens?: number;
    cacheWriteTokens?: number;
    /** 占用上下文 token（父线程按占用做预算的消费值） */
    contextTokens?: number;
    /** 计费 token 总量（成本展示；不参与占用预算） */
    billableTokens?: number;
  };
  /** 结果摘要（终态时前 200 字符；TaskList 行渲染用） */
  resultSummary?: string;
};

/** 条目 → 视图（剥离 runtime；补全 subagentType/updatedAt/usage/结果摘要） */
export function toSubAgentTaskView(task: SubAgentTask): SubAgentTaskView {
  return {
    id: task.id,
    status: task.status,
    prompt: task.prompt,
    ...(task.subagentType ? { subagentType: task.subagentType } : {}),
    ...(task.readOnly === true ? { readOnly: true } : {}),
    ...(task.result !== undefined ? { result: task.result } : {}),
    ...(task.structuredResult !== undefined
      ? { structuredResult: task.structuredResult }
      : {}),
    ...(task.schemaMode ? { schemaMode: task.schemaMode } : {}),
    ...(task.schemaFallback === true ? { schemaFallback: true } : {}),
    createdAt: task.createdAt,
    ...(task.updatedAt !== undefined ? { updatedAt: task.updatedAt } : {}),
    ...(task.finishedAt !== undefined ? { finishedAt: task.finishedAt } : {}),
    ...(task.usage ? { usage: task.usage } : {}),
    ...(task.result
      ? { resultSummary: task.result.slice(0, 200).trim() }
      : {}),
  };
}
