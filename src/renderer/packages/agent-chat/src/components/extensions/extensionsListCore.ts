/**
 * extensionsListCore — 扩展列表排序/过滤/格式化纯逻辑。
 *
 * 字段缺失（undefined/null/0/空串）一律降级隐藏，UI 结构不变；
 * 排序语义：installCount/rating/publishedDate 降序、name 升序，缺字段条目排尾部。
 */

/** 可排序扩展条目最小面（installed/market 两种行的公共字段，均可缺省） */
export interface SortableExtensionItem {
	/** 扩展 id */
	id: string;
	/** 展示名 */
	displayName: string;
	/** 安装量（市场数据，缺失降级隐藏） */
	installCount?: number | null;
	/** 评分 0~5（市场数据，缺失降级隐藏） */
	rating?: number | null;
	/** 发布时间戳（缺失降级隐藏） */
	publishedDate?: number | null;
	/** 是否已认证发布者（缺失降级隐藏） */
	verified?: boolean | null;
}

/** 排序键（官方排序菜单四项） */
export type ExtensionsSortBy = 'installs' | 'rating' | 'name' | 'publishedDate';

/** 查询解析结果 */
export interface ParsedExtensionsQuery {
	/** 去除 @ 语法后的关键词 */
	text: string;
	/** 过滤器（@installed 等；缺省无） */
	filter?: 'installed';
	/** 排序键（@sort: 前缀；缺省无） */
	sortBy?: ExtensionsSortBy;
}

/** 扩展 id 拆分结果 */
export interface ExtensionIdParts {
	/** 发布者段 */
	publisher: string;
	/** 名称段 */
	name: string;
}

/** 拆分 publisher.name 形式的扩展 id（无点号全归 name） */
export function splitExtensionId(id: string): ExtensionIdParts {
	const idx = id.indexOf('.');
	if (idx <= 0) {
		return { publisher: '', name: id };
	}
	return { publisher: id.slice(0, idx), name: id.slice(idx + 1) };
}

/** 安装量缩写格式化：≥1M 用 M、≥1k 用 k（一位小数去尾零），其余原样 */
export function formatInstallCount(count: number): string {
	if (count >= 1000000) {
		return trimTrailingZero((count / 1000000).toFixed(1)) + 'M';
	}
	if (count >= 1000) {
		return trimTrailingZero((count / 1000).toFixed(1)) + 'k';
	}
	return String(count);
}

/** 去除小数尾零（1.0 → 1） */
function trimTrailingZero(text: string): string {
	return text.endsWith('.0') ? text.slice(0, -2) : text;
}

/** 评分格式化（0~5 保留一位小数；非法值返回 null 降级隐藏） */
export function formatRating(rating: number | null | undefined): string | null {
	if (typeof rating !== 'number' || !Number.isFinite(rating) || rating < 0 || rating > 5) {
		return null;
	}
	return trimTrailingZero(rating.toFixed(1));
}

/** 字段存在性判定（undefined/null/空串/0 视为缺失 → 降级隐藏） */
export function isFieldPresent(value: string | number | boolean | null | undefined): boolean {
	if (value === undefined || value === null || value === '' || value === 0) {
		return false;
	}
	return true;
}

/**
 * 解析扩展搜索框 @ 语法（官方 Query.parse 子集）：
 * `@installed` 过滤、`@sort:<key>` 排序，其余 token 作为关键词。
 */
export function parseExtensionsQuery(raw: string): ParsedExtensionsQuery {
	let text = '';
	let filter: ParsedExtensionsQuery['filter'];
	let sortBy: ParsedExtensionsQuery['sortBy'];
	for (const token of raw.trim().split(/\s+/)) {
		if (!token) {
			continue;
		}
		if (token === '@installed') {
			filter = 'installed';
		} else if (token.startsWith('@sort:')) {
			const key = token.slice(6);
			if (key === 'installs' || key === 'rating' || key === 'name' || key === 'publishedDate') {
				sortBy = key;
			}
		} else {
			text = text ? `${text} ${token}` : token;
		}
	}
	return { text, filter, sortBy };
}

/** 数值降序比较（undefined/null 排尾部） */
function descNumber(a: number | null | undefined, b: number | null | undefined): number {
	const av = typeof a === 'number' && Number.isFinite(a) ? a : -1;
	const bv = typeof b === 'number' && Number.isFinite(b) ? b : -1;
	return bv - av;
}

/**
 * 扩展列表排序：installCount/rating/publishedDate 降序、name 升序（displayName
 * 不区分大小写）；不改原数组。
 */
export function sortExtensionItems<T extends SortableExtensionItem>(
	items: readonly T[],
	sortBy: ExtensionsSortBy
): T[] {
	const sorted = [...items];
	sorted.sort((a, b) => {
		switch (sortBy) {
			case 'installs':
				return descNumber(a.installCount, b.installCount);
			case 'rating':
				return descNumber(a.rating, b.rating);
			case 'publishedDate':
				return descNumber(a.publishedDate, b.publishedDate);
			case 'name':
			default:
				return a.displayName.toLowerCase().localeCompare(b.displayName.toLowerCase());
		}
	});
	return sorted;
}
