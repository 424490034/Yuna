/**
 * advisorModelCall — advisor 单次模型调用与失败退避重试循环（IO 执行体）。
 *
 * 口径：
 * - 每次调用前驻留暂停门控，单次调用由看门狗硬超时包裹；
 * - 限流类错误按 Retry-After 有界等待重试，真实长配额窗口进隔离舱；
 * - 其余可重试失败按连续失败次数指数退避（向下抖动、错误文本提示提权、上限 30s），
 *   不可重试错误与预算耗尽登记失败后丢弃；
 * - 失败 fail-open 返回 dropped，绝不抛出。
 */
import { generateText, stepCountIs, type ToolSet } from 'ai';
import type { ProviderOptions } from '@ai-sdk/provider-utils';

import type { AIAssistantRuntimeConfig } from '../../core/types';
import { createLanguageModel } from '../../core/modelFactory';
import { STRATEGY_OBSERVE_ERROR_CLASSIFIED } from '../../core/strategy-events/eventTypes';
import { emitObserve } from '../../core/strategy-events/strategyEventBus';
import { waitBeforeModelCall } from '../../core/pause/pauseBoundary';
import {
  ADVISOR_FAILURE_BACKOFF_BASE_DELAY_MS,
  ADVISOR_FAILURE_BACKOFF_MAX_DELAY_MS,
  ADVISOR_FAILURE_MAX_RETRIES,
  isAdvisorRetryableFailure,
  resolveAdvisorFailureBackoff,
  resolveAdvisorFailureText,
} from './advisorFailureBackoffCore';
import {
  isAdvisorRateLimitError,
  parseAdvisorRetryAfterMs,
  planAdvisorRateLimitWait,
  recordAdvisorFailure,
  recordAdvisorSuccess,
} from './advisorQuarantineCore';
import { runAdvisorWatchdog, sleepAbortable } from './advisorWatchdogCore';

/** advisor 审阅选项 */
export interface AdvisorReviewOptions {
  /** 第二模型运行时配置（设置页 roleModels.advisor 解析产物） */
  modelConfig: AIAssistantRuntimeConfig;
  /** 供应商特定参数（服务等级继承在此透传） */
  providerOptions?: ProviderOptions;
  /** 审阅系统提示词（目录 agent.advisor.system） */
  systemPrompt: string;
  /** 本轮 transcript（驱逐/切分/有界装配在管线内完成） */
  transcript: string;
  /** 只读工具子集（缺省则纯文本审阅） */
  tools?: ToolSet;
  /** 跨轮已产出旁注指纹集（命中即不重复产出，防跨轮重注入） */
  previouslySeen?: ReadonlySet<string>;
  /** 最大工具步数（防审阅模型陷入工具循环，默认 3） */
  maxToolSteps?: number;
  /** 输出上限（默认 800） */
  maxOutputTokens?: number;
  /** 单次审阅超时（看门狗硬上限，默认 60s） */
  timeoutMs?: number;
  /** 线程 id，用于暂停门控与守卫键 */
  threadId?: string;
  /** 作用域守卫键（threadId 缺省时用于隔离工作区/会话/任务，防跨工作区状态串扰） */
  scopeKey?: string;
  /** 外部取消信号 */
  signal?: AbortSignal;
  /** 限流等待重试次数上限（默认 2） */
  rateLimitMaxRetries?: number;
  /** 限流等待单次上限（默认 30s，超过视为真实长配额窗口） */
  rateLimitMaxDelayMs?: number;
  /** 限流退避起始值（默认 1s） */
  rateLimitBaseDelayMs?: number;
  /** 普通失败退避起始值（默认 1s） */
  failureBackoffBaseDelayMs?: number;
  /** 普通失败退避单次上限（默认 30s） */
  failureBackoffMaxDelayMs?: number;
  /** 普通失败重试次数上限（默认 2，不含首次调用） */
  failureMaxRetries?: number;
  /** 工具结果驱逐字节预算（默认与审阅输入上限一致） */
  evictionBudgetBytes?: number;
}

/** 默认工具步数上限 */
const ADVISOR_DEFAULT_MAX_TOOL_STEPS = 3;
/** 默认输出 token 上限 */
const ADVISOR_DEFAULT_MAX_OUTPUT_TOKENS = 800;
/** 默认单次审阅超时（看门狗硬上限） */
const ADVISOR_DEFAULT_TIMEOUT_MS = 60_000;
/** 限流等待重试次数上限 */
const ADVISOR_RATE_LIMIT_MAX_RETRIES = 2;
/** 限流等待单次上限（超过视为真实长配额窗口） */
const ADVISOR_RATE_LIMIT_MAX_DELAY_MS = 30_000;
/** 限流退避起始值 */
const ADVISOR_RATE_LIMIT_BASE_DELAY_MS = 1_000;

/** 模型调用重试循环结果：raw=成功原文；dropped=本轮丢弃 */
export type AdvisorAttemptResult = { kind: 'raw'; raw: string } | { kind: 'dropped' };

/** 发射 advisor 失败处置观测（error_classified，phase=advisor 区分来源） */
export function observeAdvisorDisposition(input: {
  /** 线程 id（缺省不附） */
  threadId?: string;
  /** 处置动作 */
  action: string;
  /** 处置原因 */
  reason: string;
  /** 是否可重试 */
  retryable: boolean;
  /** 是否继续（等待后重试） */
  cont: boolean;
}): void {
  emitObserve(
    STRATEGY_OBSERVE_ERROR_CLASSIFIED,
    {
      phase: 'advisor',
      action: input.action,
      retryable: input.retryable,
      truncated: false,
      transport: 'advisor',
      cont: input.cont,
      reason: input.reason,
    },
    { ...(input.threadId ? { threadId: input.threadId } : {}) },
  );
}

/** 执行单次模型调用（多步审阅每步前驻留暂停门控；超时中止由看门狗信号负责） */
async function callAdvisorModelOnce(
  options: AdvisorReviewOptions,
  prompt: string,
  watchdogSignal: AbortSignal,
): Promise<string> {
  const result = await generateText({
    model: createLanguageModel(options.modelConfig),
    system: options.systemPrompt,
    prompt,
    ...(options.tools
      ? { tools: options.tools, stopWhen: stepCountIs(options.maxToolSteps ?? ADVISOR_DEFAULT_MAX_TOOL_STEPS) }
      : {}),
    maxOutputTokens: options.maxOutputTokens ?? ADVISOR_DEFAULT_MAX_OUTPUT_TOKENS,
    temperature: 0,
    ...(options.providerOptions ? { providerOptions: options.providerOptions } : {}),
    // info 多步审阅每步前同样驻留，避免暂停期间后台继续调用模型
    prepareStep: async () => {
      await waitBeforeModelCall({
        ...(options.threadId ? { threadId: options.threadId } : {}),
        ...(options.signal ? { signal: options.signal } : {}),
      });
      return {};
    },
    abortSignal: options.signal ? AbortSignal.any([options.signal, watchdogSignal]) : watchdogSignal,
  });
  return result.text;
}

/**
 * 带失败退避的模型调用循环：限流类按 Retry-After 有界等待；其余可重试失败按
 * 连续失败次数指数退避（向下抖动 + 提示提权 + 上限）；不可重试/预算耗尽/看门狗
 * 超时登记失败后丢弃。失败绝不抛出。
 */
export async function callAdvisorModelWithRetry(
  options: AdvisorReviewOptions,
  prompt: string,
  basis: string,
): Promise<AdvisorAttemptResult> {
  // info 普通失败连续计数（限流等待不计入，二者退避口径独立）
  let failureCount = 0;
  // info 限流等待计数（仅限流类失败递增，避免被普通失败重试消耗预算）
  let rateLimitAttempt = 0;
  // info 限流重试预算内的等待重试循环
  for (;;) {
    // 暂停门控：用户暂停期间不发起模型调用（不计入看门狗超时）
    await waitBeforeModelCall({
      ...(options.threadId ? { threadId: options.threadId } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
    });
    // 看门狗包裹单次调用：超时强制中止，不拖轮末收口
    const outcome = await runAdvisorWatchdog((signal) => callAdvisorModelOnce(options, prompt, signal), {
      timeoutMs: options.timeoutMs ?? ADVISOR_DEFAULT_TIMEOUT_MS,
      ...(options.signal ? { signal: options.signal } : {}),
    });
    if (outcome.status === 'completed') {
      recordAdvisorSuccess(basis);
      return { kind: 'raw', raw: outcome.value };
    }
    // 外部取消：静默丢弃
    if (outcome.status === 'aborted') {
      return { kind: 'dropped' };
    }
    // 看门狗超时：登记失败后丢弃（不重试，避免再耗一个完整超时窗口）
    if (outcome.status === 'timed-out') {
      recordAdvisorFailure(basis, { kind: 'error', nowMs: Date.now() });
      return { kind: 'dropped' };
    }
    // 限流类：按 Retry-After 制定有界等待计划
    if (isAdvisorRateLimitError(outcome.error)) {
      const retryAfterMs = parseAdvisorRetryAfterMs(outcome.error);
      const plan = planAdvisorRateLimitWait({
        retryAfterMs,
        attempt: rateLimitAttempt,
        maxRetries: options.rateLimitMaxRetries ?? ADVISOR_RATE_LIMIT_MAX_RETRIES,
        maxDelayMs: options.rateLimitMaxDelayMs ?? ADVISOR_RATE_LIMIT_MAX_DELAY_MS,
        baseDelayMs: options.rateLimitBaseDelayMs ?? ADVISOR_RATE_LIMIT_BASE_DELAY_MS,
      });
      if (plan.action === 'degrade') {
        // 真实长配额窗口进隔离舱（带窗口时长冷却）并告警；其余直接丢弃
        if (plan.reason === 'long-window') {
          const verdict = recordAdvisorFailure(basis, {
            kind: 'quota',
            nowMs: Date.now(),
            ...(retryAfterMs !== undefined ? { cooldownMs: retryAfterMs } : {}),
          });
          if (verdict.justQuarantined) {
            observeAdvisorDisposition({
              threadId: options.threadId,
              action: 'quarantine',
              reason: `配额窗口隔离至 ${verdict.untilMs}${verdict.latched ? '（加闩）' : ''}`,
              retryable: true,
              cont: false,
            });
          }
        }
        return { kind: 'dropped' };
      }
      // 等待观测 + 可中止等待后重试
      observeAdvisorDisposition({
        threadId: options.threadId,
        action: 'wait',
        reason: `限流等待 ${plan.waitMs}ms（第 ${rateLimitAttempt + 1} 次）`,
        retryable: true,
        cont: true,
      });
      rateLimitAttempt += 1;
      await sleepAbortable(plan.waitMs, options.signal);
      if (options.signal?.aborted) {
        return { kind: 'dropped' };
      }
      continue;
    }
    // 非限流失败：连续失败计数 + 可重试判定
    failureCount += 1;
    const maxRetries = options.failureMaxRetries ?? ADVISOR_FAILURE_MAX_RETRIES;
    if (!isAdvisorRetryableFailure(outcome.error) || failureCount > maxRetries) {
      recordAdvisorFailure(basis, { kind: 'error', nowMs: Date.now() });
      return { kind: 'dropped' };
    }
    const waitMs = resolveAdvisorFailureBackoff({
      attempt: failureCount,
      failureText: resolveAdvisorFailureText(outcome.error),
      baseDelayMs: options.failureBackoffBaseDelayMs ?? ADVISOR_FAILURE_BACKOFF_BASE_DELAY_MS,
      maxDelayMs: options.failureBackoffMaxDelayMs ?? ADVISOR_FAILURE_BACKOFF_MAX_DELAY_MS,
    });
    observeAdvisorDisposition({
      threadId: options.threadId,
      action: 'wait',
      reason: `失败退避 ${waitMs}ms（连续第 ${failureCount} 次）`,
      retryable: true,
      cont: true,
    });
    await sleepAbortable(waitMs, options.signal);
    if (options.signal?.aborted) {
      return { kind: 'dropped' };
    }
  }
}
