/**
 * 压缩救援分隔线视图纯函数（AC3/AC5 渲染辅助）：
 * 识别消息 meta 中的分隔线结构化数据，供消息分发处与组件共用。
 */

/** 分隔线类型标记（与主进程 COMPACTION_DIVIDER_KIND 口径一致） */
export const COMPACTION_DIVIDER_META_KIND = 'compaction_divider' as const;

/** 压缩方法值域（compacted 为未知方法或旧记录回落值） */
export const COMPACTION_DIVIDER_METHODS = [
	'soft',
	'handoff',
	'snapcompact',
	'shake',
	'remote',
	'compacted',
] as const;

/** 压缩方法（分隔线标注用） */
export type CompactionDividerMethod = (typeof COMPACTION_DIVIDER_METHODS)[number];

/** 已知压缩方法集合（归一判定用） */
const COMPACTION_DIVIDER_METHOD_SET: ReadonlySet<string> = new Set(
	COMPACTION_DIVIDER_METHODS,
);

/** 判定值是否为已知压缩方法 */
export function isCompactionDividerMethod(
	value: unknown,
): value is CompactionDividerMethod {
	return typeof value === 'string' && COMPACTION_DIVIDER_METHOD_SET.has(value);
}

/** 归一压缩方法：未知或缺失值回落 compacted（旧记录兼容） */
export function normalizeCompactionDividerMethod(
	value: unknown,
): CompactionDividerMethod {
	return isCompactionDividerMethod(value) ? value : 'compacted';
}

/** 压缩方法对应的 i18n 文案键 */
export function compactionDividerMethodLabelKey(
	method: CompactionDividerMethod,
): string {
	return `agent.compactionDivider.method.${method}`;
}

/** token 数千分位格式化（缺失回落 0，徽标与卡片共用同一口径） */
export function formatCompactionTokenCount(value: number | undefined): string {
	return (value ?? 0).toLocaleString('en-US');
}

/** 分隔线徽标渲染所需最小结构（与主进程 CompactionDivider 字段同构） */
export type CompactionDividerMeta = {
	/** 类型标记（分隔线识别键） */
	kind?: string;
	/** 压缩级别 */
	level?: string;
	/** 压缩触发原因 */
	trigger?: string;
	/** 压缩方法（旧记录缺省） */
	method?: string;
	/** 压缩前 token 估算 */
	tokensBefore?: number;
	/** 压缩后 token 估算 */
	tokensAfter?: number;
	/** 估算释放 token 数 */
	freedTokens?: number;
	/** 被压缩消息条数 */
	compressedCount?: number;
	/** 保留原文消息条数 */
	keptCount?: number;
	/** snapcompact 归档帧数（可选；主进程缺省不提供时徽标不展示帧数） */
	snapcompactFrames?: number;
	/** 压缩发生时间戳（毫秒） */
	at?: number;
};

/** 从消息 meta 中读出分隔线数据（非分隔线返回 null） */
export function readCompactionDividerMeta(
	meta: unknown
): CompactionDividerMeta | null {
	if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
		return null;
	}
	const divider = (meta as { compactionDivider?: unknown }).compactionDivider;
	if (!divider || typeof divider !== 'object' || Array.isArray(divider)) {
		return null;
	}
	const record = divider as Record<string, unknown>;
	if (record.kind !== COMPACTION_DIVIDER_META_KIND) {
		return null;
	}
	return divider as CompactionDividerMeta;
}

/** 判定消息 meta 是否为分隔线（严格匹配类型标记，与既有压缩卡互斥） */
export function isCompactionDividerMeta(meta: unknown): boolean {
	return readCompactionDividerMeta(meta) !== null;
}
