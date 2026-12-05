/**
 * 钩子执行契约（稳定结果语义 + 异常与超时隔离）
 *
 * 口径：
 * - 处理器可声明 ok / block / override；运行时额外产生 error / timeout；
 * - 钩子按注册顺序执行；block 立即短路，override 后者覆盖前者；
 * - 注入型附加上下文按注册顺序去重累积，阻断时整体丢弃；
 * - 超时与异常都不得挂死主流程，也不得把 allowed 置为 false；
 * - 聚合状态优先暴露运行时失败：block > timeout > error > override > ok。
 */

import {
  appendHookContext,
  classifyHookResult,
  resolveDefaultBlockReason,
  type HookDefinition,
  type HookErrorRecord,
  type HookKind,
  type HookPayload,
  type HookRunResult,
  type HookOutcome,
  type HookOutcomeStatus,
} from './hookResultCore';
import { resolveHookTimeoutMs, runHookHandlerWithTimeout } from './hookTimeoutCore';

export {
  DEFAULT_HOOK_FAILURE_POLICY,
  DEFAULT_HOOK_TIMEOUT_MS,
  HookTimeoutSignal,
  classifyHookResult,
  formatHookFailureReason,
  type HookDefinition,
  type HookErrorRecord,
  type HookFailurePolicy,
  type HookHandler,
  type HookKind,
  type HookOutcome,
  type HookOutcomeStatus,
  type HookPayload,
  type HookResult,
  type HookRunResult,
  type HookVerdict,
} from './hookResultCore';

export {
  dropMalformedContextMessages,
  mergeToolResultPatches,
  type HookContextMessage,
  type HookContextWarn,
  type ToolResultPatch,
} from './hookSharedEventCore';

/**
 * 执行指定类型的钩子
 *
 * @param kind 钩子类型
 * @param hooks 全部钩子（内部按类型过滤，保持注册顺序）
 * @param payload 执行载荷
 * @returns 执行结论
 */
export async function runHooks(
  kind: HookKind,
  hooks: readonly HookDefinition[],
  payload: HookPayload = {},
): Promise<HookRunResult> {
  const results: HookRunResult['results'] = [];
  const outcomes: HookOutcome[] = [];
  const errors: HookErrorRecord[] = [];
  const notes: string[] = [];
  const additionalContext: string[] = [];
  let input = payload.input;
  let content = payload.result;
  /** 替换前的原始工具结果引用（后置钩子改写内容时保留，便于审计回查） */
  const originalContent = payload.result;
  let sawOverride = false;
  let sawTimeout = false;
  let sawError = false;

  for (const hook of hooks) {
    if (hook.kind !== kind) {
      continue;
    }
    const outcome = await runHookHandlerWithTimeout(
      hook.handler,
      { ...payload, input },
      resolveHookTimeoutMs(hook.timeoutMs),
    );
    if (outcome.status === 'error' || outcome.status === 'timeout') {
      if (outcome.status === 'timeout') {
        sawTimeout = true;
      } else {
        sawError = true;
      }
      errors.push({
        name: hook.name,
        message: outcome.message ?? '未知错误',
        kind: outcome.status,
      });
      outcomes.push({
        name: hook.name,
        status: outcome.status,
        message: outcome.message,
        durationMs: outcome.durationMs,
      });
      continue;
    }

    const result = outcome.value;
    const verdict = result ? classifyHookResult(result) : 'ok';
    outcomes.push({
      name: hook.name,
      status: verdict,
      ...(result ? { result } : {}),
      durationMs: outcome.durationMs,
    });
    results.push({ name: hook.name, ...(result ? { result } : {}) });
    if (!result) {
      continue;
    }

    if (verdict === 'block') {
      return {
        status: 'block',
        allowed: false,
        blockedBy: hook.name,
        reason: result.reason ?? resolveDefaultBlockReason(kind),
        input,
        content,
        ...(originalContent !== undefined ? { originalContent } : {}),
        // info 阻断的调用不会继续，已收集的附加上下文整体丢弃
        additionalContext: [],
        results,
        outcomes,
        errors,
        notes,
      };
    }

    if (verdict === 'override') {
      sawOverride = true;
      if (result.input !== undefined) {
        input = result.input;
      } else if (result.mutatedInput !== undefined) {
        input = result.mutatedInput;
      }
      if (result.content !== undefined) {
        content = result.content;
      }
    }
    appendHookContext(additionalContext, result.additionalContext);
    if (result.note) {
      notes.push(result.note);
    }
  }

  const status: HookOutcomeStatus = sawTimeout
    ? 'timeout'
    : sawError
      ? 'error'
      : sawOverride
        ? 'override'
        : 'ok';
  return {
    status,
    allowed: true,
    input,
    content,
    ...(originalContent !== undefined ? { originalContent } : {}),
    additionalContext,
    results,
    outcomes,
    errors,
    notes,
  };
}
