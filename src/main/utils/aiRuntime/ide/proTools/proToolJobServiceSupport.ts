/**
 * proToolJobServiceSupport — 专业工具任务服务内部辅助
 *
 * 负责提交前守卫、请求归一化、结果映射与快照复制。
 */

import { decideProToolInvocation, type ProToolPolicy } from './proToolPolicyCore';
import type { ProToolRegistry } from './proToolRegistryCore';
import type { ProToolAdapterResult } from './proToolAdapterTypes';
import {
  normalizeArgs,
  normalizeCwd,
  normalizeEnv,
} from './proToolAdapterInput';
import {
  PRO_TOOL_JOB_TERMINAL_STATUSES,
  type ProToolJobFailure,
  type ProToolJobFailureCode,
  type ProToolJobRequest,
  type ProToolJobRequestSummary,
  type ProToolJobResult,
  type ProToolJobSnapshot,
  type ProToolJobStatus,
} from './proToolJobServiceTypes';

/** 守卫通过后的可执行请求 */
export interface ProToolJobPreparedRequest {
  /** 归一化后的参数 */
  args: string[];
  /** 归一化后的工作目录 */
  cwd: string | null;
  /** 合并后的附加环境变量 */
  env: Record<string, string>;
  /** 是否需要网络 */
  network: boolean;
  /** 计划写入路径 */
  writePaths: string[];
  /** 生效超时（毫秒） */
  timeoutMs: number;
  /** 生效输出上限（字节） */
  maxOutputBytes: number;
  /** 主机可见请求快照 */
  summary: ProToolJobRequestSummary;
}

/** 提交前守卫结果 */
export type ProToolJobPreparation =
  | { accepted: true; request: ProToolJobPreparedRequest }
  | {
      accepted: false;
      failure: ProToolJobFailure;
      timeoutMs: number;
      maxOutputBytes: number;
      summary: ProToolJobRequestSummary;
    };

/** 任务终态映射结果 */
export interface ProToolJobOutcome {
  /** 终态状态 */
  status: ProToolJobStatus;
  /** 执行结果 */
  result: ProToolJobResult | null;
  /** 失败说明 */
  failure: ProToolJobFailure | null;
}

/** 判断状态是否为终态 */
export function isTerminalJobStatus(status: ProToolJobStatus): boolean {
  return PRO_TOOL_JOB_TERMINAL_STATUSES.includes(status);
}

/** 归一化正数上限，非法值回退默认值 */
export function normalizeJobLimit(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return Math.floor(value);
}

/** 归一化状态过滤条件，未传时返回 null 表示不过滤 */
export function normalizeJobStatuses(
  status?: ProToolJobStatus | readonly ProToolJobStatus[],
): readonly ProToolJobStatus[] | null {
  if (status === undefined) {
    return null;
  }
  if (typeof status === 'string') {
    return [status];
  }
  return status;
}

/** 复制任务快照，隔离内部可变状态 */
export function cloneJobSnapshot(snapshot: ProToolJobSnapshot): ProToolJobSnapshot {
  return {
    ...snapshot,
    request: {
      ...snapshot.request,
      args: [...snapshot.request.args],
      envKeys: [...snapshot.request.envKeys],
      writePaths: [...snapshot.request.writePaths],
    },
    result: snapshot.result ? { ...snapshot.result } : null,
    failure: snapshot.failure ? { ...snapshot.failure } : null,
  };
}

/** 构造取消结果 */
export function createCancelledOutcome(reason: string): ProToolJobOutcome {
  return { status: 'cancelled', result: null, failure: { code: 'cancelled', reason } };
}

/** 构造失败结果 */
export function createFailedOutcome(code: ProToolJobFailureCode, reason: string): ProToolJobOutcome {
  return { status: 'failed', result: null, failure: { code, reason } };
}

/** 将适配器结果映射为任务结果 */
function toJobResult(result: ProToolAdapterResult): ProToolJobResult {
  return {
    code: result.code,
    ok: result.ok,
    stdout: result.stdout,
    stderr: result.stderr,
    exitCode: result.exitCode,
    outputBytes: result.outputBytes,
    durationMs: result.durationMs,
    error: result.error,
    timedOut: result.timedOut,
    cancelled: result.cancelled,
    outputLimitExceeded: result.outputLimitExceeded,
  };
}

/** 将适配器结果代码映射为任务终态 */
export function mapAdapterOutcome(result: ProToolAdapterResult): ProToolJobOutcome {
  const mapped = toJobResult(result);
  switch (result.code) {
    case 'ok':
      return { status: 'succeeded', result: mapped, failure: null };
    case 'timeout':
      return { status: 'timed_out', result: mapped, failure: { code: 'timeout', reason: result.reason } };
    case 'cancelled':
      return { status: 'cancelled', result: mapped, failure: { code: 'cancelled', reason: result.reason } };
    case 'output_limit':
      return {
        status: 'output_limit',
        result: mapped,
        failure: { code: 'output_limit', reason: result.reason },
      };
    case 'disabled':
      return { status: 'rejected', result: null, failure: { code: 'disabled', reason: result.reason } };
    case 'unavailable':
      return { status: 'rejected', result: null, failure: { code: 'unavailable', reason: result.reason } };
    case 'policy_denied':
      return { status: 'rejected', result: null, failure: { code: 'policy_denied', reason: result.reason } };
    case 'invalid_request':
      return {
        status: 'rejected',
        result: null,
        failure: { code: 'invalid_request', reason: result.reason },
      };
    default:
      return { status: 'failed', result: mapped, failure: { code: 'failed', reason: result.reason } };
  }
}

/** 构造原始请求快照（归一化失败时使用） */
function fallbackSummary(request: ProToolJobRequest): ProToolJobRequestSummary {
  return {
    args: request.args ? [...request.args] : [],
    cwd: request.cwd ?? null,
    envKeys: request.env ? Object.keys(request.env) : [],
    network: request.network === true,
    writePaths: request.writePaths ? [...request.writePaths] : [],
  };
}

/** 提交前统一守卫：策略、可用性与输入校验 */
export function prepareProToolJob(input: {
  registry: ProToolRegistry;
  policy: ProToolPolicy;
  request: ProToolJobRequest;
}): ProToolJobPreparation {
  const { registry, policy, request } = input;
  const decision = decideProToolInvocation(policy, {
    tool: request.tool,
    cwd: request.cwd,
    writePaths: request.writePaths,
    network: request.network,
    timeoutMs: request.timeoutMs,
    maxOutputBytes: request.maxOutputBytes,
  });
  const limits = {
    timeoutMs: decision.effectiveTimeoutMs,
    maxOutputBytes: decision.effectiveMaxOutputBytes,
  };
  const summary = fallbackSummary(request);
  if (!decision.allowed) {
    return { accepted: false, failure: { code: 'policy_denied', reason: decision.reason }, ...limits, summary };
  }

  const status = registry.getStatus(request.tool);
  if (!status.enabled) {
    return {
      accepted: false,
      failure: { code: 'disabled', reason: status.unavailableReason ?? `专业工具 ${request.tool} 未启用` },
      ...limits,
      summary,
    };
  }
  if (!status.available || !status.executablePath) {
    return {
      accepted: false,
      failure: { code: 'unavailable', reason: status.unavailableReason ?? `工具 ${request.tool} 不可用` },
      ...limits,
      summary,
    };
  }

  try {
    const args = normalizeArgs(request.args);
    const cwd = normalizeCwd(request.cwd);
    const env = normalizeEnv({}, request.env);
    const writePaths = request.writePaths ? [...request.writePaths] : [];
    const network = request.network === true;
    return {
      accepted: true,
      request: {
        args,
        cwd,
        env,
        network,
        writePaths,
        ...limits,
        summary: { args: [...args], cwd, envKeys: Object.keys(env), network, writePaths: [...writePaths] },
      },
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { accepted: false, failure: { code: 'invalid_request', reason }, ...limits, summary };
  }
}
