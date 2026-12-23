/**
 * contentSearchAccumulator — 全文搜索流式结果累积器（有界 + 增量快照）。
 *
 * 消费 match 事件增量合并到分组；快照只克隆本轮变更的分组，未变更分组复用上次引用，
 * 保证 React 渲染可按引用短路；分组数与单组命中数设有硬上限，防止极端命中撑爆内存/渲染。
 */

/** 单条匹配（与主进程 ContentSearchFileGroup 契约一致） */
export interface ContentSearchMatch {
	line: number;
	/** 1-based 结束行（多行匹配时 > line；结果列表据此显示 +N 标记） */
	endLine: number;
	col: number;
	preview: string;
	ranges: Array<{ start: number; end: number }>;
	/** 上下文行（--context 展开模式；不参与命中计数与替换） */
	isContext?: boolean;
}

/** 单文件匹配组 */
export interface ContentSearchFileGroup {
	rootKey: string;
	rel: string;
	fileName: string;
	matches: ContentSearchMatch[];
}

/** 结果集上限（分组数 / 单组命中数） */
export interface ContentSearchBounds {
	/** 文件分组上限 */
	maxGroups: number;
	/** 单文件命中条数上限 */
	maxMatchesPerGroup: number;
}

/** 默认分组上限（与主进程 2 万命中预算相称，防止极端仓库撑爆渲染） */
export const MAX_RESULT_GROUPS = 4000;

/** 默认单组命中上限 */
export const MAX_RESULT_MATCHES_PER_GROUP = 20000;

/** 累积器句柄 */
export interface ContentSearchAccumulator {
	/** 追加一条命中（超限丢弃并标记截断） */
	applyMatch(rootKey: string, rel: string, fileName: string, match: ContentSearchMatch): void;
	/** 是否因结果集上限发生截断 */
	truncated(): boolean;
	/** 导出快照（无变更时返回上次引用；变更分组重新克隆） */
	snapshot(): ContentSearchFileGroup[];
}

/**
 * 创建有界增量累积器。
 * @param bounds 结果集上限（缺省用模块常量）
 */
export function createContentSearchAccumulator(bounds: ContentSearchBounds = {
	maxGroups: MAX_RESULT_GROUPS,
	maxMatchesPerGroup: MAX_RESULT_MATCHES_PER_GROUP,
}): ContentSearchAccumulator {
	/** 活跃分组（内部可变，快照时克隆） */
	const live = new Map<string, ContentSearchFileGroup>();
	/** 分组到达顺序（渲染顺序稳定） */
	const order: string[] = [];
	/** 本轮变更分组键 */
	const dirty = new Set<string>();
	/** 已发布分组（对外不可变引用） */
	const published = new Map<string, ContentSearchFileGroup>();
	/** 上次快照数组（无变更时复用） */
	let cache: ContentSearchFileGroup[] = [];
	/** 截断标记 */
	let capped = false;

	return {
		applyMatch(rootKey, rel, fileName, match) {
			const key = `${rootKey}\u0000${rel}`;
			let group = live.get(key);
			if (!group) {
				if (live.size >= bounds.maxGroups) {
					capped = true;
					return;
				}
				group = { rootKey, rel, fileName, matches: [] };
				live.set(key, group);
				order.push(key);
			}
			if (group.matches.length >= bounds.maxMatchesPerGroup) {
				capped = true;
				return;
			}
			group.matches.push(match);
			dirty.add(key);
		},
		truncated() {
			return capped;
		},
		snapshot() {
			if (dirty.size === 0) {
				return cache;
			}
			for (const key of dirty) {
				const group = live.get(key);
				if (!group) {
					continue;
				}
				// info 仅克隆本轮变更分组：未变更分组复用已发布对象，渲染层可按引用短路
				published.set(key, {
					rootKey: group.rootKey,
					rel: group.rel,
					fileName: group.fileName,
					matches: [...group.matches],
				});
			}
			dirty.clear();
			cache = order.flatMap((key) => {
				const group = published.get(key);
				return group ? [group] : [];
			});
			return cache;
		},
	};
}
