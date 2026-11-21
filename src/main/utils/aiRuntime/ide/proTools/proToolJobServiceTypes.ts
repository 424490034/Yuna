/**
 * proToolJobServiceTypes — 专业工具任务服务类型与默认值
 *
 * 只描述任务请求、快照、结果、失败与列表过滤，不包含执行逻辑。
 */

import type {
  ProToolAdapterCode,
  ProToolAdapterId,
} from './proToolAdapterTypes';
import type { ProToolPolicy } from './proToolPolicyCore';
import type { ProToolRegistry } from './proToolRegistryCore';
import type { ProToolRunner } from './proToolRunnerCore';

/** 默认任务并发上限 */
export const PRO_TOOL_JOB_DEFAULT_MAX_CONCURRENT = 2;

/** 默认保留的终态任务数量 */
export const PRO_TOOL_JOB_DEFAULT_MAX_HISTORY = 50;

/** 任务终态列表 */
export const PRO_TOOL_JOB_TERMINAL_STATUSES: readonly ProToolJobStatus[] = [
  'succeeded',
  'failed',
  'cancelled',
  'timed_out',
  'output_limit',
  'rejected',
];

/** 任务状态 */
export type ProToolJobStatus =
  | 'queued'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'timed_out'
  | 'output_limit'
  | 'rejected';

/** 任务失败代码 */
export type ProToolJobFailureCode =
  | 'disabled'
  | 'unavailable'
  | 'policy_denied'
  | 'invalid_request'
  | 'failed'
  | 'timeout'
  | 'cancelled'
  | 'output_limit';

/** 任务失败说明 */
export interface ProToolJobFailure {
  /** 失败代码 */
  code: ProToolJobFailureCode;
  /** 用户可见原因 */
  reason: string;
}

/** 主机提交的任务请求 */
export interface ProToolJobRequest {
  /** 目标工具 */
  tool: ProToolAdapterId;
  /** 参数数组（不经过 shell） */
  args?: readonly string[];
  /** 工作目录 */
  cwd?: string;
  /** 附加环境变量 */
  env?: Readonly<Record<string, string>>;
  /** 请求超时（毫秒） */
  timeoutMs?: number;
  /** 请求输出上限（字节） */
  maxOutputBytes?: number;
  /** 是否需要网络 */
  network?: boolean;
  /** 计划写入路径 */
  writePaths?: readonly string[];
}

/** 任务请求快照（不暴露环境变量值） */
export interface ProToolJobRequestSummary {
  /** 归一化后的参数 */
  args: string[];
  /** 归一化后的工作目录 */
  cwd: string | null;
  /** 附加环境变量键名 */
  envKeys: string[];
  /** 是否需要网络 */
  network: boolean;
  /** 计划写入路径 */
  writePaths: string[];
}

/** 任务执行结果 */
export interface ProToolJobResult {
  /** 适配器结果代码 */
  code: ProToolAdapterCode;
  /** 是否成功 */
  ok: boolean;
  /** 标准输出文本 */
  stdout: string;
  /** 标准错误文本 */
  stderr: string;
  /** 退出码 */
  exitCode: number | null;
  /** 收集到的输出字节 */
  outputBytes: number;
  /** 运行耗时（毫秒） */
  durationMs: number;
  /** 结构化错误 */
  error: string | null;
  /** 是否超时 */
  timedOut: boolean;
  /** 是否取消 */
  cancelled: boolean;
  /** 是否超过输出上限 */
  outputLimitExceeded: boolean;
}

/** 任务快照 */
export interface ProToolJobSnapshot {
  /** 任务标识 */
  id: string;
  /** 目标工具 */
  tool: ProToolAdapterId;
  /** 当前状态 */
  status: ProToolJobStatus;
  /** 提交时间（毫秒） */
  submittedAt: number;
  /** 开始时间（毫秒） */
  startedAt: number | null;
  /** 结束时间（毫秒） */
  finishedAt: number | null;
  /** 生效超时（毫秒） */
  timeoutMs: number;
  /** 生效输出上限（字节） */
  maxOutputBytes: number;
  /** 请求快照 */
  request: ProToolJobRequestSummary;
  /** 执行结果 */
  result: ProToolJobResult | null;
  /** 失败说明 */
  failure: ProToolJobFailure | null;
}

/** 任务服务构造参数 */
export interface ProToolJobServiceOptions {
  /** 专业工具注册表 */
  registry: ProToolRegistry;
  /** 调用策略（缺省允许已启用的目标工具） */
  policy?: ProToolPolicy;
  /** 基础环境变量 */
  env?: Readonly<Record<string, string | undefined>>;
  /** 共享运行器 */
  runner?: ProToolRunner;
  /** 任务并发上限 */
  maxConcurrent?: number;
  /** 终态任务保留上限 */
  maxHistory?: number;
}

/** 任务列表过滤条件 */
export interface ProToolJobListFilter {
  /** 状态过滤（单个或多个） */
  status?: ProToolJobStatus | readonly ProToolJobStatus[];
  /** 返回数量上限 */
  limit?: number;
}
