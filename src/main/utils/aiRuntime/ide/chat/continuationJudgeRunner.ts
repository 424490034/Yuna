/**
 * continuationJudgeRunner — 「意外停」续跑判定的单轮 LLM judge 执行体。
 *
 * 复用辅助角色模型（roleModels.judge）对末轮 assistant 正文做 yes/no 二分类：
 * 判定「声称要继续/调用工具却停住」→ 供通用续跑守卫决定是否自动续跑。
 * 失败 fail-open 返回 undefined（不因 judge 异常触发续跑）。
 */
import { generateText } from 'ai';

import type { AIAssistantRuntimeConfig } from '../../core/types';
import { createLanguageModel } from '../../core/modelFactory';
import { isRetryableOneshotError, runOneshotRetry } from '../../core/oneshotRetryCore';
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
  /** 输出上限（默认 8：仅需一个 YES/NO token） */
  maxOutputTokens?: number;
  /** 单次判定超时（默认 15s，与上游同量级） */
  timeoutMs?: number;
  /** 是否使用结果缓存（默认 true：同文本不重复调用） */
  useCache?: boolean;
}

/** 默认输出 token 上限 */
const JUDGE_DEFAULT_MAX_OUTPUT_TOKENS = 8;
/** 默认超时（15s） */
const JUDGE_DEFAULT_TIMEOUT_MS = 15_000;

/** judge 结果缓存上限（有界 FIFO，防无界增长） */
const JUDGE_CACHE_MAX = 200;
/** 文本 → 判定结果缓存（同文本不重复调用 judge，节省成本） */
const judgeResultCache = new Map<string, boolean>();

/** 计算文本缓存键（FNV-1a 32 位哈希 + 长度；避免长文本直接作 key） */
function judgeCacheKey(message: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < message.length; i += 1) {
    hash ^= message.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${message.length}:${(hash >>> 0).toString(16)}`;
}

/** 写入缓存（超限时淘汰最早一条） */
function writeJudgeCache(key: string, value: boolean): void {
  if (judgeResultCache.size >= JUDGE_CACHE_MAX) {
    const oldest = judgeResultCache.keys().next().value;
    if (oldest !== undefined) {
      judgeResultCache.delete(oldest);
    }
  }
  judgeResultCache.set(key, value);
}

/**
 * 执行一次意外停判定：返回 true/false，无法解析或异常返回 undefined。
 * 绝不抛出（调用方为 fire-and-forget 续跑判定）；同文本命中缓存时直接复用。
 */
export async function runUnexpectedStopJudge(
  options: UnexpectedStopJudgeOptions,
): Promise<boolean | undefined> {
  const useCache = options.useCache !== false;
  const cacheKey = judgeCacheKey(options.message);
  if (useCache) {
    const cached = judgeResultCache.get(cacheKey);
    if (cached !== undefined) {
      return cached;
    }
  }
  try {
    // info 一次性判定幂等：瞬态失败重试一次，超时信号按每次尝试重建
    const retried = await runOneshotRetry({
      run: () =>
        generateText({
          model: createLanguageModel(options.modelConfig),
          prompt: buildUnexpectedStopJudgePrompt({ message: options.message }),
          maxOutputTokens: options.maxOutputTokens ?? JUDGE_DEFAULT_MAX_OUTPUT_TOKENS,
          temperature: 0,
          abortSignal: AbortSignal.timeout(options.timeoutMs ?? JUDGE_DEFAULT_TIMEOUT_MS),
        }),
      isRetryable: isRetryableOneshotError,
    });
    const result = retried.value;
    const verdict = parseUnexpectedStopAnswer(result.text);
    if (verdict !== undefined && useCache) {
      writeJudgeCache(cacheKey, verdict);
    }
    return verdict;
  } catch {
    // info 判定失败 fail-open：返回 undefined（按未判定处理，不触发文本续跑）
    return undefined;
  }
}
