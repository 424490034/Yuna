/**
 * openEditorsCore — 「已打开的编辑器」分节的纯逻辑：
 * 待保存标签筛选（保存全部数据源）、未保存计数与首个脏标签选择、行排序与拖拽落点/重排下标计算。
 * 供组件、文件保存链与测试共用，避免同类判定在多处漂移。
 */

import type { EditorTab } from '../components/editor/EditorTabBar';
import { isMediaPreviewActive } from '../utils/mediaPreview';

/** 拖拽落点相对目标行的位置（上半=before / 下半=after） */
export type OpenEditorsDropPosition = 'before' | 'after';

/** 「已打开的编辑器」行排序模式（editorOrder=按编辑器打开顺序） */
export type OpenEditorsSortOrder = 'editorOrder' | 'alphabetical' | 'fullPath';

/** 路径末段（反斜杠归一后取最后一段） */
export function openEditorsBaseName(path: string): string {
	const segs = path.replace(/\\/g, '/').split('/').filter(Boolean);
	return segs[segs.length - 1] ?? path;
}

/** 标签展示名：参考项目 tab 用消歧名，其余取路径末段 */
export function openEditorsTabName(tab: EditorTab): string {
	return tab.displayName ?? openEditorsBaseName(tab.filePath);
}

/** 未保存（脏）标签计数（分节头徽标数据源） */
export function countDirtyTabs(tabs: readonly EditorTab[]): number {
	return tabs.reduce((count, tab) => (tab.dirty ? count + 1 : count), 0);
}

/** 首个未保存标签 id（按传入顺序取首个脏标签；无脏标签返回 null） */
export function firstDirtyTabId(tabs: readonly EditorTab[]): string | null {
	return tabs.find((tab) => tab.dirty)?.id ?? null;
}

/** fullPath 排序键（根键前缀 + 相对路径，避免多根同名路径相互穿插） */
function openEditorsFullPathKey(tab: EditorTab): string {
	return `${tab.rootKey ?? ''}\u0000${tab.filePath}`;
}

/**
 * 按排序模式排列标签（不修改入参）：
 * editorOrder=保持原序；alphabetical=按展示名；fullPath=按完整相对路径。
 */
export function sortTabsForOpenEditors(tabs: readonly EditorTab[], order: OpenEditorsSortOrder): EditorTab[] {
	const sorted = [...tabs];
	if (order === 'alphabetical') {
		sorted.sort((a, b) => openEditorsTabName(a).localeCompare(openEditorsTabName(b)));
	} else if (order === 'fullPath') {
		sorted.sort((a, b) => openEditorsFullPathKey(a).localeCompare(openEditorsFullPathKey(b)));
	}
	return sorted;
}

/** 判定标签是否待保存：脏标记或存在未保存草稿缓冲 */
export function isTabSavable(tab: EditorTab): boolean {
	return tab.dirty || typeof tab.draft === 'string';
}

/** 判定标签可否落盘：排除只读、加载失败占位与媒体预览（无文本缓冲） */
export function isTabWritable(tab: EditorTab): boolean {
	return tab.readonly !== true && tab.loadError !== true && !isMediaPreviewActive(tab);
}

/** 筛选可落盘的待保存标签（保存全部的数据源） */
export function pickSavableTabs(tabs: readonly EditorTab[]): EditorTab[] {
	return tabs.filter((tab) => isTabSavable(tab) && isTabWritable(tab));
}

/** 行拖拽落点判定：光标在行上半区插到该行前，下半区插到该行后 */
export function dropPositionFromClientY(clientY: number, rowTop: number, rowHeight: number): OpenEditorsDropPosition {
	return clientY > rowTop + rowHeight / 2 ? 'after' : 'before';
}

/**
 * 组内重排插入下标：拖动 fromTabId 落到 toTabId 前/后。
 * 先从序列移除来源项再计算目标下标，规避同向移动的索引偏移；
 * 来源或目标不在序列内、或二者相同时返回 null（不重排）。
 */
export function reorderIndexForDrop(
	tabIds: readonly string[],
	fromTabId: string,
	toTabId: string,
	position: OpenEditorsDropPosition
): number | null {
	if (fromTabId === toTabId) {
		return null;
	}
	const from = tabIds.indexOf(fromTabId);
	const target = tabIds.indexOf(toTabId);
	if (from < 0 || target < 0) {
		return null;
	}
	const without = tabIds.filter((id) => id !== fromTabId);
	const targetIdx = without.indexOf(toTabId);
	if (targetIdx < 0) {
		return null;
	}
	return position === 'before' ? targetIdx : targetIdx + 1;
}
