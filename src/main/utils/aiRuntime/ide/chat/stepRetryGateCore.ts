/**
 * stepRetryGateCore — step 级瞬态失败重试安全门纯核心。
 *
 * 口径（step 粒度的重试语义）：
 * - 仅当前失败 step 自身零输出、无未回工具调用且错误可重试时，才允许同模型退避后仅重放该 step；
 * - 每个 step 独立最多重试 5 次（6 次尝试），退避 500ms 起倍增、封顶 10s、±10% 抖动；
 * - 服务端 Retry-After 不超过本地封顶时优先采用，超过封顶按 normal 模式拒绝本次重试；
 * - 用量上限、签名内容拒绝、传输重试耗尽、畸形工具调用纠正、超时/中止一律不参与 step 重试。
 */

import type { ModelMessage } from 'ai';
import {
  decideTransportRetryDelayMs,
  TRANSPORT_RETRY_MAX_RETRIES,
} from '../../core/transportRetryPolicyCore';

/** step 重试拒绝原因（诊断与测试用） */
export type StepRetryRejectReason =
  | 'aborted'
  | 'timed_out'
  | 'usage_limit'
  | 'signed_content_rejection'
  | 'transport_exhausted'
  | 'not_retryable'
  | 'malformed_function_call'
  | 'open_tool_calls'
  | 'step_had_output'
  | 'max_attempts'
  | 'retry_after_exceeded';

/** step 重试安全门入参 */
export interface StepRetryGateInput {
  /** 是否已超时中止 */
  timedOut: boolean;
  /** 用户是否已中止 */
  aborted: boolean;
  /** 错误是否可重试 */
  retryable: boolean;
  /** 当前失败 step 自身是否已产出（正文/思考/工具参数/工具调用） */
  stepHadOutput: boolean;
  /** 是否存在未回结果的工具调用 */
  hasOpenToolCalls: boolean;
  /** 是否命中畸形工具调用错误（交由纠正续跑） */
  malformedFunctionCall: boolean;
  /** 是否命中用量上限/额度耗尽 */
  usageLimit: boolean;
  /** 是否命中签名内容拒绝 */
  signedContentRejection: boolean;
  /** 传输层重试是否已耗尽 */
  transportRetriesExhausted: boolean;
  /** 当前 step 已消耗的重试次数（0 = 首次失败） */
  failedAttempts: number;
  /** 最大重试次数（缺省 TRANSPORT_RETRY_MAX_RETRIES） */
  maxRetries?: number;
  /** 服务端建议重试等待（毫秒） */
  retryAfterMs?: number;
  /** 随机源（便于测试注入） */
  random?: () => number;
}

/** step 重试安全门结论 */
export interface StepRetryGateDecision {
  /** 是否执行本次 step 级重试 */
  retry: boolean;
  /** 重试前退避等待毫秒数（拒绝时为 0） */
  delayMs: number;
  /** 拒绝原因（允许重试时缺省） */
  rejectReason?: StepRetryRejectReason;
}

/**
 * 判定当前失败 step 是否允许同模型退避重试，并给出等待时长。
 * @param input 安全门入参
 */
export function decideStepRetry(input: StepRetryGateInput): StepRetryGateDecision {
  const reject = (rejectReason: StepRetryRejectReason): StepRetryGateDecision => ({
    retry: false,
    delayMs: 0,
    rejectReason,
  });
  if (input.aborted) {
    return reject('aborted');
  }
  if (input.timedOut) {
    return reject('timed_out');
  }
  if (input.usageLimit) {
    return reject('usage_limit');
  }
  if (input.signedContentRejection) {
    return reject('signed_content_rejection');
  }
  if (input.transportRetriesExhausted) {
    return reject('transport_exhausted');
  }
  if (!input.retryable) {
    return reject('not_retryable');
  }
  if (input.malformedFunctionCall) {
    return reject('malformed_function_call');
  }
  if (input.hasOpenToolCalls) {
    return reject('open_tool_calls');
  }
  if (input.stepHadOutput) {
    return reject('step_had_output');
  }
  const maxRetries =
    input.maxRetries !== undefined && Number.isFinite(input.maxRetries)
      ? Math.max(0, Math.floor(input.maxRetries))
      : TRANSPORT_RETRY_MAX_RETRIES;
  const failedAttempts =
    Number.isFinite(input.failedAttempts) && input.failedAttempts > 0
      ? Math.floor(input.failedAttempts)
      : 0;
  if (failedAttempts >= maxRetries) {
    return reject('max_attempts');
  }
  const delayDecision = decideTransportRetryDelayMs(
    failedAttempts + 1,
    input.retryAfterMs,
    input.random,
  );
  if (!delayDecision.retryable) {
    return reject('retry_after_exceeded');
  }
  return { retry: true, delayMs: delayDecision.delayMs };
}

/**
 * 构造 step 级重试重建流的消息序列：本轮基础历史 + 已完成步骤产出。
 * 返回新数组且不修改入参；失败 step 自身零输出无需重放，已完成步骤与工具副作用不重放。
 * @param turnMessages 本轮基础历史消息
 * @param completedStepMessages 已成功完成步骤的产出消息
 */
export function buildStepRetryReplayMessages(
  turnMessages: readonly ModelMessage[],
  completedStepMessages: readonly ModelMessage[],
): ModelMessage[] {
  return [...turnMessages, ...completedStepMessages];
}
