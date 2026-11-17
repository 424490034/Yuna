/**
 * continuationJudgeRunner — 「意外停」续跑判定的单轮 LLM judge 执行体。
 *
 * 复用辅助角色模型（roleModels.judge）对末轮 assistant 正文做 yes/no 二分类：
 * 判定「声称要继续/调用工具却停住」→ 供通用续跑守卫决定是否自动续跑。
 * 执行管线统一走判官 runner：瞬态重试 + 结果缓存（消息指纹 → 判定，
 * TTL + 容量上限）+ 持久性拒绝冷却；失败 fail-open 返回 undefined
 * （不因 judge 异常触发续跑）。
 */
import { generateText } from 'ai';

import { aiLogger } from '../../../logger';
import type { AIAssistantRuntimeConfig } from '../../core/types';
import { createLanguageModel } from '../../core/modelFactory';
import { JUDGMENT_CACHE_MAX_ENTRIES, JUDGMENT_CACHE_TTL_MS, JudgmentCache, judgmentFingerprint } from '../../core/judgment/judgmentCache';
import {
  JudgmentCooldown,
  JudgmentRunner,
  JudgmentTimeoutCooldown,
  toJudgmentCostUsage,
  type JudgmentCostGate,
  type JudgmentCostGateEvent,
} from '../../core/judgment/judgmentRunner';
import { extractStepUsage } from '../../core/usageObserver';
import {
  buildUnexpectedStopJudgePrompt,
  parseUnexpectedStopAnswer,
} from './unexpectedStopJudgeCore';

/** judge 执行选项 */
export interface UnexpectedStopJudgeOptions {
  /** judge 角色模型运行时配置（设置页 roleModels.judge 解析产物） */
  modelConfig: AIAssistantRuntimeConfig;
  /** 末轮 assistant 扁平正文 */
  message: string;
  /** 用户最近一次原始请求（用于区分正常收尾和答应继续却停住） */
  request?: string;
  /** 输出上限（默认 8：仅需一个 YES/NO token） */
  maxOutputTokens?: number;
  /** 单次判定超时（默认 15s，与模型服务调用同量级） */
  timeoutMs?: number;
  /** 是否使用结果缓存（默认 true：同文本不重复调用） */
  useCache?: boolean;
  /** 成本门（宿主按线程预算注入；缺省不设成本门） */
  costGate?: JudgmentCostGate;
  /** 成本门事件（可观测） */
  onCostGate?: (event: JudgmentCostGateEvent) => void;
}

/** 默认输出 token 上限 */
const JUDGE_DEFAULT_MAX_OUTPUT_TOKENS = 8;
/** 默认超时（15s） */
const JUDGE_DEFAULT_TIMEOUT_MS = 15_000;

/** 统一判官结果缓存（消息指纹 → 判定；TTL 内同文本不重复调用） */
const unifiedJudgeCache = new JudgmentCache<boolean>({
  ttlMs: JUDGMENT_CACHE_TTL_MS,
  maxEntries: JUDGMENT_CACHE_MAX_ENTRIES,
});

/** 统一判官候选冷却（持久性拒绝后 5min 内跳过模型，fail-open 结论不变） */
const unifiedJudgeCooldown = new JudgmentCooldown();

/** 统一判官候选超时冷却（卡死候选 30s 内跳过，避免连续拖住续跑判定） */
const unifiedJudgeTimeoutCooldown = new JudgmentTimeoutCooldown();

/** 统一判官执行体（瞬态重试 + 缓存 + 拒绝/超时冷却 + 超时可观测） */
const unifiedJudgeRunner = new JudgmentRunner<boolean>({
  cache: unifiedJudgeCache,
  cooldown: unifiedJudgeCooldown,
  timeoutCooldown: unifiedJudgeTimeoutCooldown,
  // info 超时冷却窗口内不会重复触发：日志按真实超时次数输出，不刷屏
  onTimeout: (event) => {
    aiLogger.warn(
      `[ide-agent] 续跑判官候选超时，冷却跳过: model=${event.candidateId}, ` +
        `timeout=${event.timeoutMs}ms, cooldown=${event.cooldownMs}ms`,
    );
  },
});

/**
 * 执行一次意外停判定：返回 true/false，无法解析或异常返回 undefined。
 * 绝不抛出（调用方为 fire-and-forget 续跑判定）；同文本命中统一缓存时直接复用。
 */
export async function runUnexpectedStopJudge(
  options: UnexpectedStopJudgeOptions,
): Promise<boolean | undefined> {
  const request = options.request?.trim();
  // info 硬截止与传输超时取同一阈值，runner 中止时同步取消底层请求
  const timeoutMs = options.timeoutMs ?? JUDGE_DEFAULT_TIMEOUT_MS;
  const outcome = await unifiedJudgeRunner.run({
    // info 缓存键同时包含用户请求与末轮正文，避免同一句进度更新在不同任务下复用旧结论
    cacheKey: judgmentFingerprint(request ? `${request}\u0000${options.message}` : options.message),
    candidateId: options.modelConfig.modelId,
    ...(options.costGate ? { costGate: options.costGate } : {}),
    ...(options.onCostGate ? { onCostGate: options.onCostGate } : {}),
    run: async (signal) => {
      const result = await generateText({
        model: createLanguageModel(options.modelConfig),
        prompt: buildUnexpectedStopJudgePrompt({
          message: options.message,
          ...(request ? { request } : {}),
        }),
        maxOutputTokens: options.maxOutputTokens ?? JUDGE_DEFAULT_MAX_OUTPUT_TOKENS,
        temperature: 0,
        // info 同时保留传输层自身超时兜底，任一信号触发即取消请求
        abortSignal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
      });
      // info 用量随判定结果返回，供成本门按真实 token 记账
      const usage = extractStepUsage({ usage: result.usage });
      return usage ? { text: result.text, usage: toJudgmentCostUsage(usage) } : { text: result.text };
    },
    parse: parseUnexpectedStopAnswer,
    fallback: undefined,
    useCache: options.useCache,
    // info 硬截止与传输超时同量级：传输层忽略信号时仍能保证单次判定有界
    attemptTimeoutMs: timeoutMs,
  });
  return outcome.value;
}
