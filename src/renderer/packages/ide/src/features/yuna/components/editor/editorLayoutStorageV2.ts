/**
 * editorLayoutStorageV2：编辑器布局持久化 v2 类型与迁移/净化纯函数。
 * v2 相比 v1 增加 preview/pinned/sticky/locked 四个扩展字段；
 * 迁移规则：v1 补默认值升级、v2 透传、未来版本拒绝；净化规则见各函数注释。
 */

import type { ISerializedGrid } from './grid/gridSerialization';

/** 组持久化条目（v2：含预览/固定/钉住/锁定扩展字段） */
export interface SavedEditorGroup {
	/** 组 id（grid 叶 id） */
	id: string;
	/** 组内 tab 引用序列 */
	tabIds: string[];
	/** 组活动 tab id */
	activeTabId: string | null;
	/** 组内最近使用栈 */
	mru: string[];
	/** v2：组内预览态 tab id（null=无预览） */
	previewTabId: string | null;
	/** v2：pinned tab id 集合 */
	pinnedTabIds: string[];
	/** v2：sticky 钉住区有序集合（区首在 tab 栏最左） */
	stickyTabIds: string[];
	/** v2：组锁定态 */
	locked: boolean;
}

/** v1 组持久化条目（迁移输入形态；mru 允许缺失） */
export interface SavedEditorGroupV1 {
	id: string;
	tabIds: string[];
	activeTabId: string | null;
	mru?: string[];
}

/** v1 持久化布局（迁移输入形态） */
export interface SavedEditorLayoutV1 {
	version: 1;
	grid: ISerializedGrid;
	activeGroupId: string;
	groups: SavedEditorGroupV1[];
}

/** 持久化的布局状态：网格 + 组成员 + 活动组（v2 含 preview/pinned/sticky/locked） */
export interface SavedEditorLayout {
	/** 版本号：2 = 含 preview/pinned/locked/sticky 字段 */
	version: 2;
	/** 网格树 */
	grid: ISerializedGrid;
	/** 活动组 id */
	activeGroupId: string;
	/** 组状态 */
	groups: SavedEditorGroup[];
}

/**
 * v1 → v2 布局迁移（纯函数）：
 * v1 数据补默认扩展字段（无预览/无固定/无钉住/未锁定）后升级；
 * v2 数据原样透传；未来版本返回 null（调用方回落单组）。
 */
export function migrateLayoutV1ToV2(
	layout: SavedEditorLayoutV1 | SavedEditorLayout | null | undefined
): SavedEditorLayout | null {
	if (!layout) return null;
	if (layout.version === 2) return layout;
	if (layout.version !== 1) return null;
	return {
		version: 2,
		grid: layout.grid,
		activeGroupId: layout.activeGroupId,
		groups: layout.groups.map((g) => ({
			id: g.id,
			tabIds: [...g.tabIds],
			activeTabId: g.activeTabId,
			mru: [...(g.mru ?? g.tabIds)],
			previewTabId: null,
			pinnedTabIds: [],
			stickyTabIds: [],
			locked: false,
		})),
	};
}

/**
 * v2 组扩展字段净化（纯函数）：恢复侧引用有效性校验——
 * pinned/sticky 引用不在 tabIds 内时剔除；sticky 按 tabIds 序重排（有序集合不变量）；
 * preview 不在 tabIds 内时清空；activeTabId/mru 失效时回退组内最后存活成员。
 * 组条目形状宽松（Partial 兼容 v1 legacy 缺失字段）。
 */
export function sanitizeGroupExtendedFields(groups: Array<Partial<SavedEditorGroup> & { id: string; tabIds: string[] }>): SavedEditorGroup[] {
	return groups.map((g) => {
		const tabSet = new Set(g.tabIds);
		const pinnedTabIds = (g.pinnedTabIds ?? []).filter((t) => tabSet.has(t));
		// sticky ⊆ pinned ∩ tabIds（钉住区按插入顺序排在 tab 栏最左，顺序以 tabIds 为准）
		const stickyTabIds = (g.stickyTabIds ?? [])
			.filter((t) => tabSet.has(t) && pinnedTabIds.includes(t))
			.sort((a, b) => g.tabIds.indexOf(a) - g.tabIds.indexOf(b));
		// pinned 补齐 sticky 引用（stick 语义 = pin + 入钉住区，二者必须成对存在）
		const mergedPinned = [...pinnedTabIds];
		for (const t of stickyTabIds) {
			if (!mergedPinned.includes(t)) mergedPinned.push(t);
		}
		// preview ∈ tabIds 才保留
		const previewTabId = g.previewTabId != null && tabSet.has(g.previewTabId) ? g.previewTabId : null;
		// 活动 tab 失效回退组内最后成员；mru 同步过滤悬空引用
		const activeTabId =
			g.activeTabId != null && tabSet.has(g.activeTabId) ? g.activeTabId : (g.tabIds[g.tabIds.length - 1] ?? null);
		const mru = (g.mru ?? []).filter((t) => tabSet.has(t));
		return { id: g.id, tabIds: [...g.tabIds], activeTabId, mru, previewTabId, pinnedTabIds: mergedPinned, stickyTabIds, locked: g.locked === true };
	});
}
