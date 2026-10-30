/**
 * 压缩救援分隔线视图纯函数（AC3/AC5 渲染辅助）：
 * 识别消息 meta 中的分隔线结构化数据，供消息分发处与组件共用。
 */

/** 分隔线类型标记（与主进程 COMPACTION_DIVIDER_KIND 口径一致） */
export const COMPACTION_DIVIDER_META_KIND = 'compaction_divider' as const;

/** 分隔线徽标渲染所需最小结构（与主进程 CompactionDivider 字段同构） */
export type CompactionDividerMeta = {
	/** 类型标记（分隔线识别键） */
	kind?: string;
	/** 压缩级别 */
	level?: string;
	/** 压缩触发原因 */
	trigger?: string;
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
