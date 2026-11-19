/**
 * proToolRunnerTypes — 专业工具运行器常量与类型
 *
 * 只包含运行参数、结果结构与默认上限，供运行器和策略模块共享。
 */

/** 默认超时（毫秒） */
export const PRO_TOOL_DEFAULT_TIMEOUT_MS = 30_000;

/** 默认输出上限（字节；stdout 与 stderr 合计） */
export const PRO_TOOL_DEFAULT_MAX_OUTPUT_BYTES = 1_000_000;

/** 默认并发上限 */
export const PRO_TOOL_DEFAULT_MAX_CONCURRENT = 2;

/** 运行器构造参数 */
export interface ProToolRunnerOptions {
  /** 最大并发数 */
  maxConcurrent?: number;
}

/** 单次运行参数 */
export interface ProToolRunOptions {
  /** 可执行文件路径 */
  command: string;
  /** 参数数组（不经过 shell 解释） */
  args?: readonly string[];
  /** 工作目录 */
  cwd?: string;
  /** 环境变量 */
  env?: Readonly<Record<string, string | undefined>>;
  /** 超时（毫秒） */
  timeoutMs?: number;
  /** 输出上限（字节） */
  maxOutputBytes?: number;
  /** 取消信号 */
  signal?: AbortSignal;
}

/** 单次运行结果 */
export interface ProToolRunResult {
  /** 是否正常退出 */
  ok: boolean;
  /** 退出码 */
  exitCode: number | null;
  /** 终止信号 */
  signal: string | null;
  /** 是否超时 */
  timedOut: boolean;
  /** 是否取消 */
  cancelled: boolean;
  /** 是否超过输出上限 */
  outputLimitExceeded: boolean;
  /** 标准输出字节 */
  stdout: Buffer;
  /** 标准错误字节 */
  stderr: Buffer;
  /** 实际收集到的总字节 */
  totalOutputBytes: number;
  /** 运行耗时（毫秒） */
  durationMs: number;
  /** 结构化错误说明 */
  error: string | null;
}

/** 排队等待者 */
export interface ProToolWaiter {
  /** 获得槽位时回调 */
  resolve: (acquired: boolean) => void;
}

/** 归一化正数，非法值回退默认值 */
export function normalizePositive(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return Math.floor(value);
}

/** 构造取消结果 */
export function buildCancelledResult(): ProToolRunResult {
  return {
    ok: false,
    exitCode: null,
    signal: null,
    timedOut: false,
    cancelled: true,
    outputLimitExceeded: false,
    stdout: Buffer.alloc(0),
    stderr: Buffer.alloc(0),
    totalOutputBytes: 0,
    durationMs: 0,
    error: '执行已取消',
  };
}
