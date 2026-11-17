/**
 * editorLeftSidebarOrder — 活动栏视图顺序/折叠/隐藏的持久化纯逻辑。
 *
 * 语义：单级顺序存储（localStorage 键 yuna:editor-left-sidebar-order-v1），
 * 归一时未知/重复视图剔除、缺失视图按默认序补尾；隐藏门禁与官方一致
 * （至少保留一个可见视图）。
 */

/** 编辑器左栏全部视图（与 EditorLeftSidebarProps 的视图联合一致） */
export type SidebarViewId = 'explorer' | 'search' | 'git' | 'extensions' | 'problems';

/** 默认视图顺序（资源管理器 / 搜索 / 源代码管理 / 扩展 / 问题） */
export const DEFAULT_SIDEBAR_VIEWS: readonly SidebarViewId[] = [
	'explorer',
	'search',
	'git',
	'extensions',
	'problems',
];

/** 顺序持久化键 */
const ORDER_STORAGE_KEY = 'yuna:editor-left-sidebar-order-v1';

/** 折叠态持久化键 */
const COLLAPSED_STORAGE_KEY = 'yuna:editor-left-sidebar-collapsed-v1';

/** 隐藏视图持久化键 */
const HIDDEN_STORAGE_KEY = 'yuna:editor-left-sidebar-hidden-v1';

/** 视图 id 合法性守卫 */
function isSidebarViewId(value: unknown): value is SidebarViewId {
	return (
		value === 'explorer' ||
		value === 'search' ||
		value === 'git' ||
		value === 'extensions' ||
		value === 'problems'
	);
}

/**
 * 顺序归一：非法输入回落默认序；持久化值按存储顺序排列，
 * 未知视图剔除、重复视图只保留首次出现、缺失视图按默认序补尾。
 */
export function normalizeSidebarOrder(stored: unknown): SidebarViewId[] {
	if (!Array.isArray(stored)) {
		return [...DEFAULT_SIDEBAR_VIEWS];
	}
	const seen = new Set<SidebarViewId>();
	const ordered: SidebarViewId[] = [];
	for (const item of stored) {
		if (!isSidebarViewId(item) || seen.has(item)) {
			continue;
		}
		seen.add(item);
		ordered.push(item);
	}
	for (const view of DEFAULT_SIDEBAR_VIEWS) {
		if (!seen.has(view)) {
			ordered.push(view);
		}
	}
	return ordered;
}

/**
 * 拖拽重排：向上拖（源在目标后）落目标位、目标后移；
 * 向下拖（源在目标前）落目标之后；同视图或未知视图不变化。
 */
export function reorderSidebarViews(
	order: readonly SidebarViewId[],
	source: SidebarViewId,
	target: SidebarViewId
): SidebarViewId[] {
	// 同视图或未知视图：不变化
	if (source === target || !order.includes(source) || !order.includes(target)) {
		return [...order];
	}
	const next = order.filter((id) => id !== source);
	const insertIdx = next.indexOf(target);
	next.splice(order.indexOf(source) < order.indexOf(target) ? insertIdx + 1 : insertIdx, 0, source);
	return next;
}

/**
 * 隐藏切换：已隐藏则取消隐藏，否则加入隐藏集；
 * 只剩一个可见视图时拒绝隐藏（官方 pinned count>1 门禁语义）。
 */
export function toggleSidebarHidden(
	hidden: readonly SidebarViewId[],
	view: SidebarViewId
): SidebarViewId[] {
	// 已隐藏 → 恢复显示
	if (hidden.includes(view)) {
		return hidden.filter((id) => id !== view);
	}
	// 门禁：至少保留一个可见视图
	const visibleCount = DEFAULT_SIDEBAR_VIEWS.filter((id) => !hidden.includes(id)).length;
	if (visibleCount <= 1) {
		return [...hidden];
	}
	return [...hidden, view];
}

/** 读取持久化顺序（未写入/损坏返回 null） */
export function readSidebarOrder(): SidebarViewId[] | null {
	try {
		const raw = window.localStorage.getItem(ORDER_STORAGE_KEY);
		if (!raw) {
			return null;
		}
		return normalizeSidebarOrder(JSON.parse(raw));
	} catch {
		return null;
	}
}

/** 写入持久化顺序（localStorage 不可用时静默） */
export function writeSidebarOrder(order: readonly SidebarViewId[]): void {
	try {
		window.localStorage.setItem(ORDER_STORAGE_KEY, JSON.stringify(order));
	} catch {
		// 存储不可用静默
	}
}

/** 读取隐藏视图集（未写入/损坏返回空集） */
export function readSidebarHidden(): SidebarViewId[] {
	try {
		const raw = window.localStorage.getItem(HIDDEN_STORAGE_KEY);
		if (!raw) {
			return [];
		}
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) {
			return [];
		}
		return parsed.filter(isSidebarViewId);
	} catch {
		return [];
	}
}

/** 写入隐藏视图集（localStorage 不可用时静默） */
export function writeSidebarHidden(hidden: readonly SidebarViewId[]): void {
	try {
		window.localStorage.setItem(HIDDEN_STORAGE_KEY, JSON.stringify(hidden));
	} catch {
		// 存储不可用静默
	}
}

/** 读取折叠态（true = 侧栏面板收起） */
export function readSidebarCollapsed(): boolean {
	try {
		return window.localStorage.getItem(COLLAPSED_STORAGE_KEY) === '1';
	} catch {
		return false;
	}
}

/** 写入折叠态（localStorage 不可用时静默） */
export function writeSidebarCollapsed(collapsed: boolean): void {
	try {
		window.localStorage.setItem(COLLAPSED_STORAGE_KEY, collapsed ? '1' : '0');
	} catch {
		// 存储不可用静默
	}
}
