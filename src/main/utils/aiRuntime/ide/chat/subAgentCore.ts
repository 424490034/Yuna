/**
 * subAgentCore — 子 agent 任务注册表纯核心（洋葱圈 Core 层）
 * 子 agent 任务工具族（TaskCreate/TaskList/TaskGet/TaskOutput/TaskStop）的
 * 状态机语义：running → completed | failed | stopped。
 * 纯逻辑无 IO：执行器由 Service 层注入。
 */

/** 子 agent 任务状态 */
export type SubAgentTaskStatus = 'running' | 'completed' | 'failed' | 'stopped';

/** 子 agent 任务（注册表条目） */
export interface SubAgentTask {
  /** 任务 id（ta-<seq>） */
  id: string;
  /** 派发 prompt */
  prompt: string;
  /** 当前状态 */
  status: SubAgentTaskStatus;
  /** 结果文本（终态回填） */
  result?: string;
  /** 创建时间 */
  createdAt: number;
  /** 终态时间 */
  finishedAt?: number;
  /** 执行上下文（Service 层持有：AbortController 等，Core 不解读） */
  runtime?: unknown;
}

/** 创建子 agent 任务条目 */
export function createSubAgentTask(seq: number, prompt: string, runtime?: unknown): SubAgentTask {
  return {
    id: `ta-${seq}`,
    prompt,
    status: 'running',
    createdAt: Date.now(),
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
      if (!task || task.status !== 'running') {
        return false;
      }
      task.status = status;
      task.result = result;
      task.finishedAt = Date.now();
      return true;
    },
  };
  return registry;
}

/** 任务状态视图（工具出参形状；runtime 不外泄） */
export type SubAgentTaskView = {
  id: string;
  status: SubAgentTaskStatus;
  prompt: string;
  result?: string;
  createdAt: number;
  finishedAt?: number;
};

/** 条目 → 视图（剥离 runtime） */
export function toSubAgentTaskView(task: SubAgentTask): SubAgentTaskView {
  return {
    id: task.id,
    status: task.status,
    prompt: task.prompt,
    ...(task.result !== undefined ? { result: task.result } : {}),
    createdAt: task.createdAt,
    ...(task.finishedAt !== undefined ? { finishedAt: task.finishedAt } : {}),
  };
}
