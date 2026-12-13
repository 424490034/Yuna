/**
 * usageAccountTotals — 用量账户总量汇总纯核心
 *
 * 把当前周期内过滤后的用量事件聚合成账户级总量（token、请求轮次、模型数、
 * 活跃天数），供用量页只读展示。空输入返回全零，由调用方决定降级文案。
 */

import type { UsageStatsTokenEvent } from '../types/ipcTypes';
import { uncachedInputTokens } from '../../../../../../../shared/ide/tokenUsage';

/** 账户总量汇总结果 */
export interface UsageAccountTotals {
	/** 累计 token 总量（未缓存输入 + 缓存读写 + 输出） */
	readonly tokens: number;
	/** 用量事件条数（请求轮次近似） */
	readonly requests: number;
	/** 涉及的不同模型数 */
	readonly models: number;
	/** 有取值的不同自然日数 */
	readonly activeDays: number;
}

/** 单条事件的 token 总量（未缓存输入 + 缓存读写 + 输出） */
function eventTokens(event: UsageStatsTokenEvent): number {
	return (
		uncachedInputTokens(event.input, event.cacheRead, event.cacheWrite) +
		(event.output ?? 0) +
		(event.cacheRead ?? 0) +
		(event.cacheWrite ?? 0)
	);
}

/** 事件时间戳对应的本地自然日键 */
function localDayKey(at: number): string {
	const d = new Date(at);
	const y = d.getFullYear();
	const m = String(d.getMonth() + 1).padStart(2, '0');
	const day = String(d.getDate()).padStart(2, '0');
	return `${y}-${m}-${day}`;
}

/** 聚合账户总量 */
export function computeUsageAccountTotals(events: readonly UsageStatsTokenEvent[]): UsageAccountTotals {
	let tokens = 0;
	const modelKeys = new Set<string>();
	const dayKeys = new Set<string>();
	for (const event of events) {
		tokens += eventTokens(event);
		modelKeys.add(event.modelId || 'unknown');
		if (Number.isFinite(event.at)) {
			dayKeys.add(localDayKey(event.at));
		}
	}
	return {
		tokens,
		requests: events.length,
		models: modelKeys.size,
		activeDays: dayKeys.size,
	};
}
