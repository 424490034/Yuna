/**
 * editorLayoutStorage：编辑器分组布局的窗口本地持久化（localStorage）。
 * 恢复失败 / 版本不符 → 返回 null，调用方回落单组（不得让编辑器区不可用）。
 */

import { readLocal, writeLocal } from '../../utils/localStore';
import { deserializeGrid, type ISerializedGrid } from './grid/gridSerialization';

/** 持久化键（窗口本地态，不进主进程） */
export const EDITOR_LAYOUT_KEY = 'yuna:editor-layout-v1';

/** 持久化的布局状态：网格 + 组成员 + 活动组 */
export interface SavedEditorLayout {
	version: 1;
	grid: ISerializedGrid;
	activeGroupId: string;
	groups: Array<{ id: string; tabIds: string[]; activeTabId: string | null; mru: string[] }>;
}

/** 保存布局（覆盖写） */
export function saveEditorLayout(state: SavedEditorLayout): void {
	try {
		writeLocal(EDITOR_LAYOUT_KEY, JSON.stringify(state));
	} catch {
		/* 序列化失败静默忽略（布局持久化为尽力而为） */
	}
}

/** 读取布局；无数据/版本不符/结构非法/解析失败返回 null */
export function loadEditorLayout(): SavedEditorLayout | null {
	try {
		const raw = readLocal(EDITOR_LAYOUT_KEY);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as Partial<SavedEditorLayout> | null;
		if (!parsed || parsed.version !== 1) return null;
		if (typeof parsed.activeGroupId !== 'string' || parsed.activeGroupId.length === 0) return null;
		if (!Array.isArray(parsed.groups)) return null;
		const grid = deserializeGrid(parsed.grid);
		if (!grid) return null;
		return {
			version: 1,
			grid: parsed.grid as ISerializedGrid,
			activeGroupId: parsed.activeGroupId,
			groups: parsed.groups.filter(
				(g): g is SavedEditorLayout['groups'][number] =>
					typeof g?.id === 'string' &&
					Array.isArray(g?.tabIds) &&
					g.tabIds.every((t) => typeof t === 'string') &&
					Array.isArray(g?.mru) &&
					g.mru.every((t) => typeof t === 'string') &&
					(g?.activeTabId === null || typeof g?.activeTabId === 'string')
			),
		};
	} catch {
		// 损坏数据：清空并回落单组
		try {
			writeLocal(EDITOR_LAYOUT_KEY, '');
		} catch {
			/* ignore */
		}
		return null;
	}
}
