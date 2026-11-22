/**
 * proToolAdapterTypes — 专业工具适配器类型定义
 *
 * 只描述适配器请求、结果、选项与集合接口，不包含执行逻辑。
 */

import type { ProToolId, ProToolRegistry, ProToolStatus } from './proToolRegistryCore';
import type { ProToolPolicy } from './proToolPolicyCore';
import type { ProToolRunner } from './proToolRunnerCore';

/** 适配器支持的工具标识 */
export type ProToolAdapterId = Extract<ProToolId, 'ida' | 'markit' | 'stencil'>;

/** 适配器工具顺序 */
export const PRO_TOOL_ADAPTER_IDS: readonly ProToolAdapterId[] = ['ida', 'markit', 'stencil'];

/** 适配器请求 */
export interface ProToolAdapterRequest {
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
  /** 取消信号 */
  signal?: AbortSignal;
}

/** 适配器结果代码 */
export type ProToolAdapterCode =
  | 'ok'
  | 'invalid_request'
  | 'disabled'
  | 'unavailable'
  | 'policy_denied'
  | 'failed'
  | 'timeout'
  | 'cancelled'
  | 'output_limit';

/** 适配器结果 */
export interface ProToolAdapterResult {
  /** 目标工具 */
  tool: ProToolAdapterId;
  /** 是否成功 */
  ok: boolean;
  /** 结果代码 */
  code: ProToolAdapterCode;
  /** 用户可见原因 */
  reason: string;
  /** 实际执行命令 */
  command: string | null;
  /** 实际参数 */
  args: string[];
  /** 实际工作目录 */
  cwd: string | null;
  /** 标准输出文本 */
  stdout: string;
  /** 标准错误文本 */
  stderr: string;
  /** 退出码 */
  exitCode: number | null;
  /** 是否超时 */
  timedOut: boolean;
  /** 是否取消 */
  cancelled: boolean;
  /** 是否超过输出上限 */
  outputLimitExceeded: boolean;
  /** 收集到的输出字节 */
  outputBytes: number;
  /** 运行耗时（毫秒） */
  durationMs: number;
  /** 结构化错误 */
  error: string | null;
}

/** 适配器构造参数 */
export interface ProToolAdapterOptions {
  /** 工具注册表 */
  registry: ProToolRegistry;
  /** 调用策略（缺省为允许已启用的目标工具） */
  policy?: ProToolPolicy;
  /** 共享运行器 */
  runner?: ProToolRunner;
  /** 基础环境变量（缺省合并 process.env） */
  env?: Readonly<Record<string, string | undefined>>;
}

/** 单个工具适配器 */
export interface ProToolAdapter {
  /** 工具标识 */
  readonly tool: ProToolAdapterId;
  /** 获取当前状态 */
  status(): ProToolStatus;
  /** 执行一次调用 */
  run(request?: ProToolAdapterRequest): Promise<ProToolAdapterResult>;
}

/** 三种工具适配器集合 */
export interface ProToolAdapterSet {
  /** IDA 适配器 */
  readonly ida: ProToolAdapter;
  /** Markit 适配器 */
  readonly markit: ProToolAdapter;
  /** Stencil 适配器 */
  readonly stencil: ProToolAdapter;
  /** 按工具标识执行 */
  run(tool: ProToolAdapterId, request?: ProToolAdapterRequest): Promise<ProToolAdapterResult>;
}
