/**
 * 运行时观测宿主：事件总线 + 剖析器 + 成本归因
 *
 * 口径：
 * - 事件总线保留最近事件，供调试包与问题复盘读取；
 * - 剖析器按轮记录耗时，供慢请求定位；
 * - 成本归因按模型/会话/用途拆分用量与金额，单价缺省为 0（只统计 token）。
 */

import { createEventBus, type EventBus } from '../../core/eventBusCore';
import { createProfiler, type ProfileAggregate, type ProfileSpan, type Profiler } from '../../core/profilerCore';
import {
  attributeCosts,
  type CostAttributionResult,
  type CostUsageSample,
  type ModelPrice,
} from '../stats/costAttributionCore';
import { aiLogger } from '../../../logger';

/** 事件总线实例 */
export const runtimeEvents: EventBus = createEventBus({ recentLimit: 300 });

/** 剖析器实例 */
export const runtimeProfiler: Profiler = createProfiler({ limit: 500 });

/** 发布运行时事件 */
export function emitRuntimeEvent(event: string, payload: unknown): number {
  return runtimeEvents.emit(event, payload);
}

/** 开始一个剖析 span，返回结束函数 */
export function beginRuntimeSpan(
  name: string,
  tags?: Record<string, string | number | boolean>,
): (endTags?: Record<string, string | number | boolean>) => ProfileSpan {
  return runtimeProfiler.start(name, tags);
}

/** 成本归因输入 */
export interface TurnUsageInput {
  /** 模型 id */
  modelId: string;
  /** 会话 id */
  threadId: string;
  /** 用量（输入/输出/缓存读取） */
  usage: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
  };
  /** 用途，缺省 turn */
  purpose?: string;
  /** 模型单价表，缺省空表（金额记 0） */
  prices?: Readonly<Record<string, ModelPrice>>;
  /** 本轮耗时（毫秒，可选） */
  durationMs?: number;
}

/**
 * 记录一轮用量并发布事件
 *
 * @param input 用量输入
 * @returns 成本归因结论
 */
export function recordTurnUsage(input: TurnUsageInput): CostAttributionResult {
  const sample: CostUsageSample = {
    modelId: input.modelId,
    threadId: input.threadId,
    purpose: input.purpose ?? 'turn',
    inputTokens: input.usage.inputTokens,
    outputTokens: input.usage.outputTokens,
    cacheReadTokens: input.usage.cacheReadTokens,
  };
  const result = attributeCosts([sample], input.prices ?? {});
  emitRuntimeEvent('chat.usage', {
    modelId: input.modelId,
    threadId: input.threadId,
    purpose: sample.purpose,
    inputTokens: result.total.inputTokens,
    outputTokens: result.total.outputTokens,
    cacheReadTokens: result.total.cacheReadTokens,
    cost: result.total.cost,
    durationMs: input.durationMs,
  });
  aiLogger.debug(
    `[runtime-observability] 轮次用量: thread=${input.threadId} model=${input.modelId} in=${result.total.inputTokens} out=${result.total.outputTokens} cost=${result.total.cost}`,
  );
  return result;
}

/** 读取最近运行时事件（时间正序） */
export function readRecentRuntimeEvents(): ReturnType<EventBus['recent']> {
  return runtimeEvents.recent();
}

/** 读取剖析记录（时间正序） */
export function readRuntimeSpans(): ProfileSpan[] {
  return runtimeProfiler.records();
}

/** 读取剖析聚合（按名称） */
export function readRuntimeProfileAggregate(): ProfileAggregate[] {
  return runtimeProfiler.aggregate();
}
