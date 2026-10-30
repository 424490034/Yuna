/**
 * advisorRunner — 旁路第二模型审阅的 IO 执行体与守卫管线。
 *
 * 管线：入口隔离/挂起检查 → 工具结果驱逐 → 增量切分 → 有界装配 →
 * 暂停门控 → 看门狗模型调用（限流等待重试）→ 分级解析 → 循环挂起判定 →
 * 发射守卫 → 隔离登记 → 观测发射。失败 fail-open 返回空数组，绝不抛出。
 */
import { generateText, stepCountIs, type ToolSet } from 'ai';

import type { AIAssistantRuntimeConfig } from '../../core/types';
import { createLanguageModel } from '../../core/modelFactory';
import { STRATEGY_OBSERVE_ERROR_CLASSIFIED, STRATEGY_OBSERVE_SALVAGE_ROUND } from '../../core/strategy-events/eventTypes';
import { emitObserve } from '../../core/strategy-events/strategyEventBus';
import { waitBeforeModelCall } from '../../core/pause/pauseBoundary';
import { buildAdvisorReviewInput, parseAdvisorNotes, type AdvisorNote } from './advisorCore';
import { admitAdvisorEmission, resetAdvisorEmission } from './advisorEmissionGuardCore';
import { resetAdvisorDelta, splitAdvisorDelta } from './advisorDeltaSplitCore';
import { evictAdvisorToolResults } from './advisorEvictionCore';
import { isAdvisorSuspended, recordAdvisorLoopOutcome, resetAdvisorLoopGuard } from './advisorLoopGuardCore';
import {
  clearAdvisorQuarantine,
  isAdvisorQuarantined,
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
  /** 外部取消信号 */
  signal?: AbortSignal;
  /** 限流等待重试次数上限（默认 2） */
  rateLimitMaxRetries?: number;
  /** 限流等待单次上限（默认 30s，超过视为真实长配额窗口） */
  rateLimitMaxDelayMs?: number;
  /** 限流退避基准（默认 1s） */
  rateLimitBaseDelayMs?: number;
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
/** 限流退避基准 */
const ADVISOR_RATE_LIMIT_BASE_DELAY_MS = 1_000;

/** 模型调用重试循环结果：raw=成功原文；dropped=本轮丢弃 */
type AdvisorAttemptResult = { kind: 'raw'; raw: string } | { kind: 'dropped' };

/** 发射 advisor 失败处置观测（error_classified，phase=advisor 区分来源） */
function observeAdvisorDisposition(
  threadId: string | undefined,
  action: string,
  reason: string,
  retryable: boolean,
  cont: boolean,
): void {
  emitObserve(
    STRATEGY_OBSERVE_ERROR_CLASSIFIED,
    { phase: 'advisor', action, retryable, truncated: false, transport: 'advisor', cont, reason },
    { ...(threadId ? { threadId } : {}) },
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
 * 带限流等待的模型调用循环：带 Retry-After 的限流等待后重试（有界）；
 * 真实长配额窗口进隔离舱；预算耗尽/无权威时间/看门狗超时/非限流失败降级丢弃。
 */
async function callAdvisorModelWithRetry(
  options: AdvisorReviewOptions,
  prompt: string,
  basis: string,
): Promise<AdvisorAttemptResult> {
  // 限流重试预算内的等待重试循环
  for (let attempt = 0; ; attempt += 1) {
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
    // 看门狗超时或非限流失败：按普通失败登记后丢弃
    if (outcome.status === 'timed-out' || !isAdvisorRateLimitError(outcome.error)) {
      recordAdvisorFailure(basis, { kind: 'error', nowMs: Date.now() });
      return { kind: 'dropped' };
    }
    // 限流类：按 Retry-After 制定有界等待计划
    const retryAfterMs = parseAdvisorRetryAfterMs(outcome.error);
    const plan = planAdvisorRateLimitWait({
      retryAfterMs,
      attempt,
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
          observeAdvisorDisposition(options.threadId, 'quarantine', `配额窗口隔离至 ${verdict.untilMs}${verdict.latched ? '（加闩）' : ''}`, true, false);
        }
      }
      return { kind: 'dropped' };
    }
    // 等待观测 + 可中止等待后重试
    observeAdvisorDisposition(options.threadId, 'wait', `限流等待 ${plan.waitMs}ms（第 ${attempt + 1} 次）`, true, true);
    await sleepAbortable(plan.waitMs, options.signal);
    if (options.signal?.aborted) {
      return { kind: 'dropped' };
    }
  }
}

/**
 * 执行一次 advisor 审阅：守卫管线（驱逐→切分→看门狗调用→解析→挂起判定→发射守卫）。
 * 失败（网络/模型异常）返回空数组，绝不抛出（调用方为 fire-and-forget）。
 */
export async function runAdvisorReview(options: AdvisorReviewOptions): Promise<AdvisorNote[]> {
  // 线程级守卫基（隔离舱/挂起/切分/发射共用的键）
  const basis = options.threadId || 'advisor-anonymous';
  // 审阅起始时间（驱逐观测耗时用）
  const startedAt = Date.now();
  try {
    // 入口隔离检查：配额冷却期内直接短路
    if (isAdvisorQuarantined(basis)) {
      return [];
    }
    // 入口挂起检查：循环守卫挂起期内跳过审阅
    if (isAdvisorSuspended(basis)) {
      return [];
    }
    // 工具结果驱逐：大工具结果按预算裁剪（保留头尾）
    const eviction = evictAdvisorToolResults(options.transcript, options.evictionBudgetBytes);
    // 驱逐观测：发生驱逐时发射 salvage 观测（块数/字节可追溯）
    if (eviction.evicted.length > 0) {
      emitObserve(
        STRATEGY_OBSERVE_SALVAGE_ROUND,
        {
          roundIndex: eviction.evicted.length,
          action: 'advisor-evict',
          ageMs: Date.now() - startedAt,
          maxBytes: eviction.evicted.reduce((sum, entry) => sum + entry.originalBytes, 0),
        },
        { ...(options.threadId ? { threadId: options.threadId } : {}) },
      );
    }
    // 增量切分：只审新增段（无新增跳过本轮）
    const delta = splitAdvisorDelta(basis, eviction.transcript);
    if (delta.mode === 'skip') {
      return [];
    }
    // 有界装配：切分结果按字节上限截断
    const transcript = buildAdvisorReviewInput(delta.segment);
    // 模型调用（限流等待重试 + 看门狗超时中止）
    const attempt = await callAdvisorModelWithRetry(
      options,
      `审阅以下主 agent 的 transcript，按 <severity>: <正文> 格式输出旁注（无问题则不输出）：\n\n${transcript}`,
      basis,
    );
    if (attempt.kind === 'dropped') {
      return [];
    }
    // 解析全量与新增旁注（previouslySeen 过滤跨轮重复）
    const totalNotes = parseAdvisorNotes(attempt.raw);
    const newNotes = parseAdvisorNotes(attempt.raw, options.previouslySeen);
    // 循环挂起判定：连续全重复达阈值挂起并告警；新指纹恢复
    const loopVerdict = recordAdvisorLoopOutcome(basis, {
      produced: newNotes.length,
      duplicated: totalNotes.length - newNotes.length,
    });
    if (loopVerdict.justSuspended) {
      observeAdvisorDisposition(options.threadId, 'suspend', `连续 ${loopVerdict.repeats} 轮重复旁注，挂起至保持期结束`, false, false);
    }
    // 发射守卫：单轮与速率上限（blocker 豁免），超限丢弃计数
    const emission = admitAdvisorEmission(basis, newNotes);
    return emission.admitted;
  } catch {
    // info fire-and-forget 语义：审阅失败静默返回空（不抛出、不阻断主链路）
    return [];
  }
}

/** 清除线程全部 advisor 守卫状态（线程删除联动/测试复位） */
export function resetAdvisorRuntimeGuards(threadId: string): void {
  const basis = threadId || 'advisor-anonymous';
  resetAdvisorLoopGuard(basis);
  resetAdvisorEmission(basis);
  resetAdvisorDelta(basis);
  clearAdvisorQuarantine(basis);
}
