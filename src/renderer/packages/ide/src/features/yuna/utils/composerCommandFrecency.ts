/**
 * composerCommandFrecency — 斜杠命令补全的频次/新近度排序（纯函数）。
 *
 * 口径：文本匹配层级优先，同层按 frecency 降序（越常用且越近越靠前），
 * 其余保持原菜单顺序，避免同名命令排序抖动。
 */
import type { SlashMenuEntry } from './composerSlashCommands';

/** 单条命令使用统计 */
export interface SlashCommandUsageStat {
	/** 累计使用次数 */
	count: number;
	/** 衰减加权使用量（仅用于同层排序比较） */
	frecency: number;
}

/** 命令使用统计表（命令名小写 → 统计） */
export type SlashCommandUsage = Record<string, SlashCommandUsageStat>;

/** 半衰期（秒；每 7 天权重减半） */
const FRECENCY_HALF_LIFE_SEC = 7 * 24 * 60 * 60;

/** 固定时间点（所有历史权重按同一比例缩放，比较结果与新近度一致） */
const FRECENCY_EPOCH_SEC = Date.UTC(2026, 0, 1) / 1000;

/** 单次使用的时间权重 */
export function frecencyWeight(nowMs: number): number {
	return 2 ** ((nowMs / 1000 - FRECENCY_EPOCH_SEC) / FRECENCY_HALF_LIFE_SEC);
}

/** 归一化持久化用量（非法字段丢弃，命令名统一小写） */
export function normalizeSlashCommandUsage(raw: unknown): SlashCommandUsage {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return {};
	}
	const result: SlashCommandUsage = {};
	for (const [name, value] of Object.entries(raw as Record<string, unknown>)) {
		const key = name.trim().toLowerCase();
		if (!key || !value || typeof value !== 'object') {
			continue;
		}
		const stat = value as { count?: unknown; frecency?: unknown };
		const count = typeof stat.count === 'number' && Number.isFinite(stat.count) ? Math.max(0, stat.count) : 0;
		const frecency =
			typeof stat.frecency === 'number' && Number.isFinite(stat.frecency) ? Math.max(0, stat.frecency) : 0;
		if (count === 0 && frecency === 0) {
			continue;
		}
		result[key] = { count, frecency };
	}
	return result;
}

/** 记录一次命令使用（返回新表，不改入参） */
export function recordSlashCommandUse(
	usage: SlashCommandUsage,
	name: string,
	nowMs: number,
): SlashCommandUsage {
	const key = name.trim().replace(/^\/+/, '').toLowerCase();
	if (!key) {
		return usage;
	}
	const prev = usage[key] ?? { count: 0, frecency: 0 };
	return {
		...usage,
		[key]: { count: prev.count + 1, frecency: prev.frecency + frecencyWeight(nowMs) },
	};
}

/** 文本匹配层级：名称前缀最高，参数形式次之，描述命中最低 */
function matchTier(entry: SlashMenuEntry, query: string): number {
	if (!query) {
		return 1;
	}
	const name = entry.name.toLowerCase();
	if (name.startsWith(query) || query.startsWith(`${name} `)) {
		return 2;
	}
	return 1;
}

/**
 * 按 frecency 对已过滤菜单排序（稳定：同层同权重保持原顺序）。
 * 不修改入参，返回新数组。
 */
export function sortSlashMenuEntriesByFrecency(
	entries: readonly SlashMenuEntry[],
	query: string,
	usage: SlashCommandUsage,
): SlashMenuEntry[] {
	const q = query.trim().toLowerCase();
	return entries
		.map((entry, index) => ({
			entry,
			index,
			tier: matchTier(entry, q),
			score: usage[entry.name.toLowerCase()]?.frecency ?? 0,
		}))
		.sort((left, right) => {
			if (left.tier !== right.tier) {
				return right.tier - left.tier;
			}
			if (left.score !== right.score) {
				return right.score - left.score;
			}
			return left.index - right.index;
		})
		.map((item) => item.entry);
}
