/**
 * subAgentCore — 子 agent 任务注册表纯核心（洋葱圈 Core 层）
 * 子 agent 任务工具族（TaskCreate/TaskList/TaskGet/TaskOutput/TaskStop）的
 * 状态机语义：running → completed | failed | stopped。
 * 纯逻辑无 IO：执行器由 Service 层注入。
 */

/** 子 agent 任务状态（waiting_input：提问门挂起，面板卡片即时切换） */
export type SubAgentTaskStatus =
  | 'running'
  | 'waiting_input'
  | 'completed'
  | 'failed'
  | 'stopped';

/** 可终态迁移的活跃态集合（finish/stopThread/恢复收敛共用） */
const ACTIVE_STATUSES: readonly SubAgentTaskStatus[] = ['running', 'waiting_input'];

/** 子 agent 任务（注册表条目） */
export interface SubAgentTask {
  /** 任务 id（ta-<seq>） */
  id: string;
  /** 派发 prompt */
  prompt: string;
  /** 委派目标定义名（subagentType；resume 重派时回传，恢复定义提示/记忆/只读 profile） */
  subagentType?: string;
  /** 创建该任务的 TaskCreate 工具调用 id（渲染层卡片锚定到创建它的消息；旧数据缺省为空串语义） */
  parentToolCallId?: string;
  /** 当前状态 */
  status: SubAgentTaskStatus;
  /** 结果文本（终态回填） */
  result?: string;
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
  };
  /** 运行期输入队列（send_input 注入的待续跑消息；进程内存态，快照剥离不持久化） */
  queuedInputs?: string[];
  /** 执行上下文（Service 层持有：AbortController 等，Core 不解读） */
  runtime?: unknown;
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
  /** 移除某线程全部任务条目（线程删除联动；持久化随快照重写自然清理） */
  removeThread(threadId: string): void;
  /** 导出全部任务（持久化用；剥离 runtime 执行上下文） */
  snapshot(): Record<string, SubAgentTask[]>;
  /** 从持久化数据恢复任务表（重启恢复；seq 续号避免新任务 id 冲突） */
  restore(data: Record<string, SubAgentTask[]>): void;
};

/** 创建注册表（模块级单例由 Service 层持有） */
export function createSubAgentRegistry(): SubAgentRegistry {
  const byThread = new Map<string, SubAgentTask[]>();
  let seq = 0;
  const registry: SubAgentRegistry = {
    create(threadId, prompt, runtime) {
      seq += 1;
      const task = createSubAgentTask(seq, prompt, runtime);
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
      task.status = status;
      task.result = result;
      task.finishedAt = Date.now();
      task.updatedAt = task.finishedAt;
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
          task.status = 'stopped';
          task.result = result;
          task.finishedAt = Date.now();
          task.updatedAt = task.finishedAt;
          stopped.push(task);
        }
      }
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
      } else if (!waiting && task.status === 'waiting_input') {
        task.status = 'running';
        task.updatedAt = Date.now();
      }
    },
    removeThread(threadId) {
      byThread.delete(threadId);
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
            ...rest
          } = task;
          void _runtime;
          void _lt;
          void _lo;
          void _qi;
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
      }
    },
  };
  return registry;
}

/** 任务状态视图（工具出参形状；runtime 不外泄） */
export type SubAgentTaskView = {
  id: string;
  status: SubAgentTaskStatus;
  prompt: string;
  /** 委派目标定义名（subagentType 委派时存在） */
  subagentType?: string;
  result?: string;
  createdAt: number;
  updatedAt?: number;
  finishedAt?: number;
  /** token 用量（用量面板与成本核算数据源） */
  usage?: {
    inputTokens: number;
    outputTokens: number;
    totalTokens?: number;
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
    ...(task.result !== undefined ? { result: task.result } : {}),
    createdAt: task.createdAt,
    ...(task.updatedAt !== undefined ? { updatedAt: task.updatedAt } : {}),
    ...(task.finishedAt !== undefined ? { finishedAt: task.finishedAt } : {}),
    ...(task.usage ? { usage: task.usage } : {}),
    ...(task.result
      ? { resultSummary: task.result.slice(0, 200).trim() }
      : {}),
  };
}
