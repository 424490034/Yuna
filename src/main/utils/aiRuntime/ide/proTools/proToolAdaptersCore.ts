/**
 * proToolAdaptersCore — 专业工具适配器核心
 *
 * 将 ida / markit / stencil 的调用请求映射到注册表、策略与外部运行器：
 * 先校验可用性与策略，再以无 shell 参数数组启动真实进程并映射结构化结果。
 */

import { decideProToolInvocation } from './proToolPolicyCore';
import { ProToolRunner, type ProToolRunResult } from './proToolRunnerCore';
import { normalizeArgs, normalizeCwd, normalizeEnv, ProToolAdapterValidationError } from './proToolAdapterInput';
import {
  type ProToolAdapter,
  type ProToolAdapterCode,
  type ProToolAdapterId,
  type ProToolAdapterOptions,
  type ProToolAdapterRequest,
  type ProToolAdapterResult,
  type ProToolAdapterSet,
} from './proToolAdapterTypes';

/** 导出适配器工具顺序 */
export { PRO_TOOL_ADAPTER_IDS } from './proToolAdapterTypes';

/** 导出适配器类型 */
export type {
  ProToolAdapter,
  ProToolAdapterCode,
  ProToolAdapterId,
  ProToolAdapterOptions,
  ProToolAdapterRequest,
  ProToolAdapterResult,
  ProToolAdapterSet,
} from './proToolAdapterTypes';

/** 导出请求校验错误 */
export { ProToolAdapterValidationError } from './proToolAdapterInput';

/** 构造空结果 */
function emptyResult(
  tool: ProToolAdapterId,
  code: ProToolAdapterCode,
  reason: string,
): ProToolAdapterResult {
  return {
    tool,
    ok: false,
    code,
    reason,
    command: null,
    args: [],
    cwd: null,
    stdout: '',
    stderr: '',
    exitCode: null,
    timedOut: false,
    cancelled: false,
    outputLimitExceeded: false,
    outputBytes: 0,
    durationMs: 0,
    error: null,
  };
}

/** 映射运行器结果代码 */
function mapResultCode(result: ProToolRunResult): ProToolAdapterCode {
  if (result.ok) {
    return 'ok';
  }
  if (result.timedOut) {
    return 'timeout';
  }
  if (result.cancelled) {
    return 'cancelled';
  }
  if (result.outputLimitExceeded) {
    return 'output_limit';
  }
  return 'failed';
}

/** 映射运行器结果 */
function mapRunResult(
  tool: ProToolAdapterId,
  context: { command: string; args: string[]; cwd: string | null },
  result: ProToolRunResult,
): ProToolAdapterResult {
  const code = mapResultCode(result);
  const reason = code === 'ok' ? `工具 ${tool} 执行完成` : result.error ?? `工具 ${tool} 执行失败`;
  return {
    ...emptyResult(tool, code, reason),
    ok: result.ok,
    command: context.command,
    args: context.args,
    cwd: context.cwd,
    stdout: result.stdout.toString('utf8'),
    stderr: result.stderr.toString('utf8'),
    exitCode: result.exitCode,
    timedOut: result.timedOut,
    cancelled: result.cancelled,
    outputLimitExceeded: result.outputLimitExceeded,
    outputBytes: result.totalOutputBytes,
    durationMs: result.durationMs,
    error: result.error,
  };
}

/** 校验请求并归一化输入 */
function normalizeRequest(
  options: ProToolAdapterOptions,
  request: ProToolAdapterRequest,
): { args: string[]; cwd: string | null; env: Record<string, string> } {
  return {
    args: normalizeArgs(request.args),
    cwd: normalizeCwd(request.cwd),
    env: normalizeEnv({ ...process.env, ...(options.env ?? {}) }, request.env),
  };
}

/** 执行单个适配器调用 */
async function executeAdapter(
  tool: ProToolAdapterId,
  options: ProToolAdapterOptions,
  runner: ProToolRunner,
  request: ProToolAdapterRequest,
): Promise<ProToolAdapterResult> {
  const status = options.registry.getStatus(tool);
  if (!status.enabled) {
    return emptyResult(tool, 'disabled', status.unavailableReason ?? `专业工具 ${tool} 未启用`);
  }
  if (!status.available || !status.executablePath) {
    return emptyResult(tool, 'unavailable', status.unavailableReason ?? `工具 ${tool} 可执行文件不可用`);
  }

  let args: string[];
  let cwd: string | null;
  let env: Record<string, string>;
  try {
    const normalized = normalizeRequest(options, request);
    args = normalized.args;
    cwd = normalized.cwd;
    env = normalized.env;
  } catch (error) {
    if (error instanceof ProToolAdapterValidationError) {
      return emptyResult(tool, 'invalid_request', error.message);
    }
    return emptyResult(tool, 'invalid_request', error instanceof Error ? error.message : String(error));
  }

  const policy = options.policy ?? { enabled: true };
  const decision = decideProToolInvocation(policy, {
    tool,
    cwd: cwd ?? undefined,
    writePaths: request.writePaths,
    network: request.network,
    timeoutMs: request.timeoutMs,
    maxOutputBytes: request.maxOutputBytes,
  });
  if (!decision.allowed) {
    return emptyResult(tool, 'policy_denied', decision.reason);
  }

  const result = await runner.run({
    command: status.executablePath,
    args,
    cwd: cwd ?? undefined,
    env,
    timeoutMs: decision.effectiveTimeoutMs,
    maxOutputBytes: decision.effectiveMaxOutputBytes,
    signal: request.signal,
  });
  return mapRunResult(tool, { command: status.executablePath, args, cwd }, result);
}

/** 创建单个工具适配器 */
export function createProToolAdapter(
  tool: ProToolAdapterId,
  options: ProToolAdapterOptions,
): ProToolAdapter {
  const runner = options.runner ?? new ProToolRunner();
  return {
    tool,
    status: () => options.registry.getStatus(tool),
    run: (request?: ProToolAdapterRequest) => executeAdapter(tool, options, runner, request ?? {}),
  };
}

/** 创建三种工具适配器集合 */
export function createProToolAdapters(options: ProToolAdapterOptions): ProToolAdapterSet {
  const ida = createProToolAdapter('ida', options);
  const markit = createProToolAdapter('markit', options);
  const stencil = createProToolAdapter('stencil', options);
  const adapters: Readonly<Record<ProToolAdapterId, ProToolAdapter>> = { ida, markit, stencil };
  return {
    ida,
    markit,
    stencil,
    run: (tool: ProToolAdapterId, request?: ProToolAdapterRequest) =>
      adapters[tool].run(request),
  };
}

/** 以一次性适配器执行调用 */
export function runProToolAdapter(
  tool: ProToolAdapterId,
  request: ProToolAdapterRequest | undefined,
  options: ProToolAdapterOptions,
): Promise<ProToolAdapterResult> {
  return createProToolAdapter(tool, options).run(request);
}
