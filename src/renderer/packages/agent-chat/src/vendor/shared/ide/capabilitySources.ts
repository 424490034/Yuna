/**
 * 能力源面板契约：按来源汇总规则/技能/钩子/MCP/命令，并支持整源启停。
 * 渲染层与主进程共用同一套分组与启用判定，避免展示与注入口径漂移。
 */

/** 能力可用性四态：可用 / 不可用 / 未探测 / 探测失败 */
export const CAPABILITY_AVAILABILITY_STATES = [
	'available',
	'unavailable',
	'unprobed',
	'probe_failed',
] as const;

/** 能力可用性状态 */
export type CapabilityAvailabilityState = (typeof CAPABILITY_AVAILABILITY_STATES)[number];

/** 能力来源标识 */
export const CAPABILITY_SOURCE_IDS = ['user', 'workspace', 'plugin', 'legacy'] as const;

/** 能力来源类型 */
export type CapabilitySourceId = (typeof CAPABILITY_SOURCE_IDS)[number];

/** 能力条目类型 */
export const CAPABILITY_KINDS = ['rule', 'skill', 'hook', 'mcp', 'command'] as const;

/** 能力条目类型 */
export type CapabilityKind = (typeof CAPABILITY_KINDS)[number];

/** 能力条目 */
export interface CapabilitySourceEntry {
	/** 条目类型 */
	kind: CapabilityKind;
	/** 条目名称 */
	name: string;
	/** 条目来源 */
	source: CapabilitySourceId;
	/** 路径或稳定标识 */
	path?: string;
	/** 展示描述 */
	description?: string;
	/** 细粒度来源 provider（技能条目标识；缺省表示未细分） */
	provider?: string;
}

/** 来源启停覆盖（false=禁用，缺省启用） */
export type CapabilitySourceOverrides = Partial<Record<CapabilitySourceId, boolean>>;

/** 带生效状态的能力条目 */
export interface CapabilitySourceEntryState extends CapabilitySourceEntry {
	/** 是否随来源启用 */
	enabled: boolean;
}

/** 按来源分组后的条目集合 */
export interface CapabilitySourceGroup {
	/** 来源标识 */
	source: CapabilitySourceId;
	/** 来源整体是否启用 */
	enabled: boolean;
	/** 来源下条目 */
	entries: CapabilitySourceEntryState[];
	/** 各类型条目数量 */
	counts: Partial<Record<CapabilityKind, number>>;
}

/** 判断来源是否启用 */
export function isCapabilitySourceEnabled(
	overrides: CapabilitySourceOverrides | undefined,
	source: CapabilitySourceId,
): boolean {
	return overrides?.[source] !== false;
}

/** 归一化来源启停覆盖（仅保留合法来源的布尔值） */
export function normalizeCapabilitySourceOverrides(
	raw: unknown,
): CapabilitySourceOverrides {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return {};
	}
	const input = raw as Record<string, unknown>;
	const out: CapabilitySourceOverrides = {};
	for (const source of CAPABILITY_SOURCE_IDS) {
		const value = input[source];
		if (typeof value === 'boolean') {
			out[source] = value;
		}
	}
	return out;
}

/** 为条目写入生效状态并丢弃被禁用来源的条目 */
export function applyCapabilitySourceState(
	entries: readonly CapabilitySourceEntry[],
	overrides: CapabilitySourceOverrides | undefined,
): CapabilitySourceEntryState[] {
	return entries
		.filter((entry) => isCapabilitySourceEnabled(overrides, entry.source))
		.map((entry) => ({ ...entry, enabled: true }));
}

/** 仅返回启用来源的条目（注入侧过滤共用） */
export function filterEnabledCapabilityEntries<T extends { source: CapabilitySourceId }>(
	entries: readonly T[],
	overrides: CapabilitySourceOverrides | undefined,
): T[] {
	return entries.filter((entry) => isCapabilitySourceEnabled(overrides, entry.source));
}

/** 按来源分组并统计各类型数量 */
export function groupCapabilitySourceEntries(
	entries: readonly CapabilitySourceEntry[],
	overrides: CapabilitySourceOverrides | undefined,
): CapabilitySourceGroup[] {
	const enabledStates = applyCapabilitySourceState(entries, overrides);
	return CAPABILITY_SOURCE_IDS.map((source) => {
		const sourceEntries = enabledStates.filter((entry) => entry.source === source);
		const counts: Partial<Record<CapabilityKind, number>> = {};
		for (const entry of sourceEntries) {
			counts[entry.kind] = (counts[entry.kind] ?? 0) + 1;
		}
		return {
			source,
			enabled: isCapabilitySourceEnabled(overrides, source),
			entries: sourceEntries,
			counts,
		};
	});
}
