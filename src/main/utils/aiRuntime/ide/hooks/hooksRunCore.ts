/**
 * 钩子执行内核：载荷序列化、stdout 结论解析与单条执行。
 *
 * 口径：
 * - 执行器由调用方注入（生产用子进程，测试用假执行器）；
 * - 非零退出码与超时视为执行失败，异常不阻断主流程；
 * - stdout 为 JSON 对象时按结论解析，否则作为只读标注（note）。
 */

import type { HookResult } from '../../core/hookContractCore';
import type { HookConfigEntry } from './hooksConfigCore';

/** 标注文本最大长度 */
export const HOOK_NOTE_MAX_LENGTH = 500;
/** 结论原因最大长度 */
export const HOOK_REASON_MAX_LENGTH = 500;

/** 单次执行请求 */
export interface HookExecRequest {
  /** 子进程命令 */
  command: string;
  /** 工作目录 */
  cwd: string;
  /** 标准输入（JSON 载荷） */
  stdin: string;
  /** 超时（毫秒） */
  timeoutMs: number;
  /** 中止信号 */
  signal?: AbortSignal;
}

/** 单次执行结果 */
export interface HookExecOutcome {
  /** 标准输出 */
  stdout: string;
  /** 标准错误 */
  stderr: string;
  /** 退出码（超时为 -1） */
  exitCode: number;
  /** 是否超时 */
  timedOut: boolean;
}

/** 执行器签名（生产为子进程，测试可替换） */
export type HookExecutor = (request: HookExecRequest) => Promise<HookExecOutcome>;

/** 单条钩子执行结论 */
export interface HookEntryRunResult {
  /** 钩子名 */
  name: string;
  /** 解析出的结论（无输出时为空） */
  result?: HookResult;
  /** 只读标注 */
  note?: string;
  /** 错误说明（非零退出/超时/解析失败之外不阻断） */
  error?: string;
  /** 是否因超时失败（用于上层归类为 timeout 而非 error） */
  timedOut?: boolean;
  /** 耗时（毫秒） */
  durationMs: number;
}

/** 执行载荷（stdin JSON） */
export interface HookExecutionPayload {
  /** 钩子名 */
  hook: string;
  /** 钩子类型 */
  kind: string;
  /** 工具名（会话结束钩子为空） */
  toolName?: string;
  /** 工具入参 */
  input?: unknown;
  /** 工具结果（后置钩子） */
  result?: unknown;
  /** 会话 id */
  sessionId: string;
  /** 工作区根 */
  workspaceRoot: string;
}

/**
 * 解析 stdout 结论
 *
 * @param stdout 子进程标准输出
 * @returns 钩子结论或只读标注；空输出返回 undefined
 */
export function parseHookStdout(stdout: string): { result?: HookResult; note?: string } | undefined {
  const trimmed = stdout.trim();
  if (!trimmed) {
    return undefined;
  }
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return { result: normalizeHookResult(parsed as Record<string, unknown>) };
      }
    } catch {
      // info 非合法 JSON 时按标注文本处理
    }
  }
  return { note: trimmed.slice(0, HOOK_NOTE_MAX_LENGTH) };
}

/**
 * 归一化钩子结论字段（忽略未知字段与非法类型）
 *
 * @param raw 原始结论对象
 * @returns 钩子结论
 */
function normalizeHookResult(raw: Record<string, unknown>): HookResult {
  const result: HookResult = {};
  if (raw.status === 'ok' || raw.status === 'block' || raw.status === 'override') {
    result.status = raw.status;
  }
  if (typeof raw.block === 'boolean') {
    result.block = raw.block;
  }
  if (typeof raw.allow === 'boolean') {
    result.allow = raw.allow;
  }
  if (typeof raw.reason === 'string' && raw.reason.trim()) {
    result.reason = raw.reason.trim().slice(0, HOOK_REASON_MAX_LENGTH);
  }
  if (raw.input !== undefined) {
    result.input = raw.input;
  }
  if (raw.mutatedInput !== undefined) {
    result.mutatedInput = raw.mutatedInput;
  }
  if (raw.content !== undefined) {
    result.content = raw.content;
  }
  if (raw.details !== undefined) {
    result.details = raw.details;
  }
  if (typeof raw.isError === 'boolean') {
    result.isError = raw.isError;
  }
  if (typeof raw.additionalContext === 'string' && raw.additionalContext.trim()) {
    result.additionalContext = raw.additionalContext.trim().slice(0, HOOK_REASON_MAX_LENGTH);
  }
  if (typeof raw.note === 'string' && raw.note.trim()) {
    result.note = raw.note.trim().slice(0, HOOK_NOTE_MAX_LENGTH);
  }
  return result;
}

/**
 * 执行单条钩子
 *
 * @param params 钩子配置、载荷、工作目录与执行器
 * @returns 执行结论（异常已收敛为 error）
 */
export async function runHookEntry(params: {
  entry: HookConfigEntry;
  payload: HookExecutionPayload;
  cwd: string;
  executor: HookExecutor;
  signal?: AbortSignal;
}): Promise<HookEntryRunResult> {
  const startedAt = Date.now();
  const stdin = JSON.stringify({ ...params.payload, hook: params.entry.name, kind: params.entry.kind });
  try {
    const outcome = await params.executor({
      command: params.entry.command,
      cwd: params.cwd,
      stdin,
      timeoutMs: params.entry.timeoutMs,
      ...(params.signal ? { signal: params.signal } : {}),
    });
    const durationMs = Date.now() - startedAt;
    if (outcome.timedOut) {
      return {
        name: params.entry.name,
        error: `执行超时（${params.entry.timeoutMs}ms）`,
        timedOut: true,
        durationMs,
      };
    }
    if (outcome.exitCode !== 0) {
      const detail = outcome.stderr.trim().slice(0, HOOK_NOTE_MAX_LENGTH);
      return {
        name: params.entry.name,
        error: `退出码 ${outcome.exitCode}${detail ? `：${detail}` : ''}`,
        durationMs,
      };
    }
    const parsed = parseHookStdout(outcome.stdout);
    return {
      name: params.entry.name,
      durationMs,
      ...(parsed?.result ? { result: parsed.result } : {}),
      ...(parsed?.note ? { note: parsed.note } : {}),
    };
  } catch (error) {
    return {
      name: params.entry.name,
      error: error instanceof Error ? error.message : String(error),
      durationMs: Date.now() - startedAt,
    };
  }
}
