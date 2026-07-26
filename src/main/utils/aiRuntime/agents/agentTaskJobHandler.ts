// info agentTaskJobHandler - agent.task 作业处理器
// info 定时任务触发时的业务逻辑入口，创建新 session 执行 agent 任务
// info 熔断机制：同一调度连续 3 次失败后暂停调度
// info 任务表行是唯一数据源，不依赖内存计数器

import { aiLogger } from '../../logger';
import { type AgentTaskInput, type JobContext, runAgentTask } from './runAgentTask';

const logger = aiLogger;

// info 熔断窗口大小 - 连续失败次数达到此值后暂停调度
const RECENT_TERMINAL_WINDOW = 3;

// info 启动恢复策略
export type RecoveryStrategy = 'abandon' | 'retry' | 'singleton';

// info 重试策略
export interface RetryPolicy {
  // info 最大尝试次数
  maxAttempts: number;
  // info 退避策略
  backoff: 'none' | 'linear' | 'exponential';
  // info 基础延迟（毫秒）
  baseDelayMs: number;
  // info 最大延迟（毫秒）
  maxDelayMs: number;
}

// info 作业终止状态
export type JobTerminalStatus = 'completed' | 'failed' | 'cancelled';

// info 作业完成事件 - 传递给 onSettled
export interface JobSettledEvent<TInput = unknown> {
  // info 作业 ID
  jobId: string;
  // info 作业类型
  type: string;
  // info 调度 ID（无调度时为 null）
  scheduleId: string | null;
  // info 终止状态
  status: JobTerminalStatus;
  // info 作业输入负载
  readonly input: TInput;
  // info 作业输出
  output?: unknown;
  // info 错误信息
  error: { message: string } | null;
  // info 尝试次数
  attempt: number;
}

// info 作业处理器接口
export interface JobHandler<TInput = unknown> {
  // info 启动恢复策略
  recovery: RecoveryStrategy;
  // info 默认队列解析器 - 按 agentId 序列化，同一 agent 不并发执行
  defaultQueue?: (input: TInput) => string;
  // info 每类型并发上限
  defaultConcurrency?: number;
  // info 默认重试策略
  defaultRetryPolicy?: RetryPolicy;
  // info 默认超时（毫秒）
  defaultTimeoutMs?: number;
  // info 执行一次任务，抛出异常表示失败
  execute(ctx: JobContext<TInput>): Promise<unknown>;
  // info 作业终止时回调（可选）
  onSettled?(event: JobSettledEvent<TInput>): void | Promise<void>;
}

// info 获取 AgentJobsService 实例的惰性访问器
// info 避免模块加载时的循环依赖，仅在运行时调用
let serviceAccessor: (() => {
  listRecentTerminalByScheduleId: (
    scheduleId: string,
    window: number,
  ) => Array<{ status: JobTerminalStatus }>;
  pauseSchedule: (scheduleId: string) => void;
}) | null = null;

// info 注册服务访问器 - 由 AgentJobsService 初始化时调用
export function setServiceAccessor(
  accessor: typeof serviceAccessor,
): void {
  serviceAccessor = accessor;
}

// info agentTaskJobHandler - agent.task 类型的作业处理器
export const agentTaskJobHandler: JobHandler<AgentTaskInput> = {
  // info 非终止作业在重启后重新入队，确保任务不丢失
  recovery: 'retry',

  // info 按 agentId 序列化 - 同一 agent 不会并发执行两个定时任务
  defaultQueue: (input) => `agent:${input.agentId}`,

  // info 单 agent 并发上限为 1
  defaultConcurrency: 1,

  // info 调度任务不在作业运行时内重试 - 失败由熔断器决定是否暂停
  defaultRetryPolicy: {
    maxAttempts: 1,
    backoff: 'none',
    baseDelayMs: 0,
    maxDelayMs: 0,
  },

  // info 执行任务 - 委托给 runAgentTask
  async execute(ctx: JobContext<AgentTaskInput>) {
    return await runAgentTask(ctx);
  },

  // info 作业终止回调 - 实现熔断器逻辑
  async onSettled(event: JobSettledEvent<AgentTaskInput>) {
    // info 仅失败且有调度 ID 时触发熔断检查
    if (event.status !== 'failed' || !event.scheduleId) return;

    // info 服务访问器未注册时跳过
    if (!serviceAccessor) {
      logger.warn('[agentTaskJobHandler] 服务访问器未注册，跳过熔断检查', {
        scheduleId: event.scheduleId,
      });
      return;
    }

    const service = serviceAccessor();

    // info 获取最近 N 次终止作业记录
    const recent = service.listRecentTerminalByScheduleId(
      event.scheduleId,
      RECENT_TERMINAL_WINDOW,
    );

    // info 不足窗口大小时不触发
    if (recent.length < RECENT_TERMINAL_WINDOW) return;

    // info 仅当全部失败时暂停调度
    if (!recent.every((j) => j.status === 'failed')) return;

    logger.warn('[agentTaskJobHandler] 调度连续失败，暂停调度', {
      scheduleId: event.scheduleId,
      window: RECENT_TERMINAL_WINDOW,
    });

    try {
      // info 暂停调度
      service.pauseSchedule(event.scheduleId);
    } catch (err) {
      logger.error('[agentTaskJobHandler] 暂停调度失败', {
        scheduleId: event.scheduleId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },
};
