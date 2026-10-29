/**
 * 子代理成本闸纯核心：子代理轮末用量入闸提取 + 轮前拒付文案
 *
 * 口径：
 * - 子代理轮末用量按父线程 id 归集并入父线程累计器（不新增线程键，容量无压力）；
 * - 输入总量以 provider totalUsage 为准，缓存读/写腿按步级用量跨步汇总（与主轮收口同口径）；
 * - 拒付文案说明父会话共享预算耗尽语义（子代理轮与主轮同门同累计器）。
 */

import type { LanguageModelUsage } from 'ai';
import type { GateTurnUsage } from './costGateCore';
import type { CostGateRefusal } from './costGateCore';
import { extractStepUsage } from '../../core/usageObserver';

/** 步级用量来源（AI SDK StepResult 最小结构；字段名兼容由提取器处理） */
export interface SubagentStepUsageSource {
  /** 步级用量（LanguageModelUsage 形态） */
  usage?: unknown;
}

/**
 * 提取子代理轮入闸用量（轮末收口数据源）
 *
 * @param input 入参：provider 总量 / 缓存读腿 / 缓存写腿
 * @returns 入闸用量；总量缺省或全零返回 null（不入账，与主轮 usage 缺失口径一致）
 */
export function extractSubagentGateUsage(input: {
  total: { inputTokens?: number; outputTokens?: number } | undefined;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}): GateTurnUsage | null {
  const inputTokens = Number(input.total?.inputTokens ?? 0);
  const outputTokens = Number(input.total?.outputTokens ?? 0);
  // info 总量无效（缺省/全零/非有限）不入账：防脏数据虚增父会话累计
  if (!Number.isFinite(inputTokens) || !Number.isFinite(outputTokens) || !(inputTokens > 0 || outputTokens > 0)) {
    return null;
  }
  return {
    inputTokens,
    outputTokens,
    ...(input.cacheReadTokens > 0 ? { cacheReadTokens: input.cacheReadTokens } : {}),
    ...(input.cacheWriteTokens > 0 ? { cacheWriteTokens: input.cacheWriteTokens } : {}),
  };
}

/**
 * 汇总步级用量缓存读/写腿（跨步累加，字段名兼容链与主轮轮末收口一致）
 *
 * @param steps 本轮全部步级结果
 * @returns 缓存读/写 token 总量
 */
export function sumStepCacheTokens(steps: ReadonlyArray<SubagentStepUsageSource>): {
  cacheReadTokens: number;
  cacheWriteTokens: number;
} {
  let cacheReadTokens = 0;
  let cacheWriteTokens = 0;
  for (const step of steps) {
    if (!step || typeof step !== 'object') {
      continue;
    }
    const usage = step.usage;
    if (!usage || typeof usage !== 'object') {
      continue;
    }
    const extracted = extractStepUsage({
      usage: usage as LanguageModelUsage & Record<string, unknown>,
    });
    if (!extracted) {
      continue;
    }
    cacheReadTokens += extracted.cachedTokens;
    cacheWriteTokens += extracted.cachedWriteTokens;
  }
  return { cacheReadTokens, cacheWriteTokens };
}

/**
 * 构造子代理轮前拒付文案（说明父会话共享预算耗尽语义）
 *
 * @param refusal 成本闸拒付结论
 * @returns 中文可操作文案（任务失败结果与观测透出共用）
 */
export function buildSubagentGateRefusalText(refusal: CostGateRefusal): string {
  return `子代理轮拒付（父会话成本闸）：${refusal.message}`;
}
