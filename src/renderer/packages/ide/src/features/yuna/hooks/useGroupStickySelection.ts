/**
 * useGroupStickySelection：分组钉住区（sticky）与多选（selection）实例动作 hook。
 * 状态写入经注入的 setGroups/groupsRef 完成（useEditorGroupsCore 的作用域内动作拆分）；
 * 模型纯函数见 editorGroupStickySelectionModel.ts。
 */

import { useCallback } from 'react';
import type { EditorGroupModel } from './editorGroupStickySelectionModel';
import {
	computeStickyCloseCleanup,
	computeToggleSelection,
	computeRangeSelection,
	computeUnselectEditor,
	normalizeStickyTabIds,
} from './editorGroupStickySelectionModel';

/** hook 注入参数（分组状态写入器与权威快照读取） */
export interface UseGroupStickySelectionParams {
	/** 分组状态函数式写入器（权威 ref 同步，规避批量 stale 快照） */
	setGroups: (updater: (prev: EditorGroupModel[]) => EditorGroupModel[]) => void;
	/** 分组状态权威快照（当前组列表） */
	groups: EditorGroupModel[];
}

/** 钉住区 + 多选动作集合 */
export interface GroupStickySelectionApi {
	/** 钉住 tab（stick = pin + 入钉住区尾） */
	stickTab: (groupId: string, tabId: string) => void;
	/** 解除钉住（回普通区首，不解除 pin） */
	unstickTab: (groupId: string, tabId: string) => void;
	/** 组内多选集合读取（无记录回落 [activeTabId] 单选形态） */
	getSelection: (groupId: string) => string[];
	/** Ctrl/Cmd 切换选中态 */
	toggleSelection: (groupId: string, tabId: string) => void;
	/** Shift 范围选（anchor 缺省回落活动 tab） */
	rangeSelection: (groupId: string, targetTabId: string, anchorTabId?: string) => void;
	/** 清除多选（保留活动单选形态） */
	clearSelection: (groupId: string) => void;
	/** Ctrl 点已选中项取消选中 */
	unselectTab: (groupId: string, tabId: string) => void;
}

/** 钉住区/多选动作 hook（纯状态作用域，无副作用） */
export function useGroupStickySelection({ setGroups, groups }: UseGroupStickySelectionParams): GroupStickySelectionApi {
	/** 钉住 tab（stick 语义 = pin + 移入钉住区尾；已 sticky 时幂等） */
	const stickTab = useCallback(
		(groupId: string, tabId: string) => {
			setGroups((prev) =>
				prev.map((g) => {
					if (g.id !== groupId) return g;
					const sticky = g.stickyTabIds ?? [];
					if (sticky.includes(tabId) || !g.tabIds.includes(tabId)) return g;
					// pin 补缺登记（不重复置顶）
					const basePinned = g.pinnedTabIds ?? [];
					const pinned = basePinned.includes(tabId) ? basePinned : [tabId, ...basePinned];
					// 移动到钉住区尾（stickyCount 位）；钉住区按插入顺序排列在 tab 栏最左
					const stickyCount = sticky.length;
					const rest = g.tabIds.filter((t) => t !== tabId);
					const tabIds = [...rest.slice(0, stickyCount), tabId, ...rest.slice(stickyCount)];
					return {
						...g,
						tabIds,
						pinnedTabIds: pinned,
						stickyTabIds: normalizeStickyTabIds([...sticky, tabId], tabIds),
						previewTabId: g.previewTabId === tabId ? null : g.previewTabId,
					};
				})
			);
		},
		[setGroups]
	);

	/** 解除钉住（移到普通区首=钉住区计数位；不解除 pin） */
	const unstickTab = useCallback(
		(groupId: string, tabId: string) => {
			setGroups((prev) =>
				prev.map((g) => {
					if (g.id !== groupId) return g;
					const sticky = g.stickyTabIds ?? [];
					if (!sticky.includes(tabId)) return g;
					const stickyCount = sticky.length;
					const rest = g.tabIds.filter((t) => t !== tabId);
					// 普通区首 = 钉住区计数位（unstick 后钉住区计数减一，目标位即原计数位）
					const tabIds = [...rest.slice(0, stickyCount - 1), tabId, ...rest.slice(stickyCount - 1)];
					return { ...g, tabIds, stickyTabIds: sticky.filter((t) => t !== tabId) };
				})
			);
		},
		[setGroups]
	);

	/** 组内多选集合读取（无记录返回 [activeTabId] 单选形态） */
	const getSelection = useCallback(
		(groupId: string): string[] => {
			const g = groups.find((x) => x.id === groupId);
			if (!g) return [];
			return g.selectedTabIds ?? (g.activeTabId != null ? [g.activeTabId] : []);
		},
		[groups]
	);

	/** Ctrl/Cmd 切换选中态（首位=active 不变量由纯函数保证） */
	const toggleSelection = useCallback(
		(groupId: string, tabId: string) => {
			setGroups((prev) =>
				prev.map((g) => {
					if (g.id !== groupId || !g.tabIds.includes(tabId)) return g;
					const selection = g.selectedTabIds ?? (g.activeTabId != null ? [g.activeTabId] : []);
					return { ...g, selectedTabIds: computeToggleSelection(selection, tabId, g.activeTabId) };
				})
			);
		},
		[setGroups]
	);

	/** Shift 范围选（anchor 缺省回落活动 tab；目标成为活动占首位） */
	const rangeSelection = useCallback(
		(groupId: string, targetTabId: string, anchorTabId?: string) => {
			setGroups((prev) =>
				prev.map((g) => {
					if (g.id !== groupId || !g.tabIds.includes(targetTabId)) return g;
					const anchor = anchorTabId ?? g.activeTabId;
					return {
						...g,
						selectedTabIds: computeRangeSelection(g.tabIds, targetTabId, anchor),
						activeTabId: targetTabId,
						mru: [targetTabId, ...g.mru.filter((t) => t !== targetTabId)],
					};
				})
			);
		},
		[setGroups]
	);

	/** 清除多选（保留活动 tab 单选形态） */
	const clearSelection = useCallback(
		(groupId: string) => {
			setGroups((prev) =>
				prev.map((g) => {
					if (g.id !== groupId) return g;
					const active = g.activeTabId;
					return { ...g, selectedTabIds: active != null ? [active] : [] };
				})
			);
		},
		[setGroups]
	);

	/** Ctrl 点击已选中项取消选中（活动位回落选中集次位，MRU 次选语义） */
	const unselectTab = useCallback(
		(groupId: string, tabId: string) => {
			setGroups((prev) =>
				prev.map((g) => {
					if (g.id !== groupId || !g.tabIds.includes(tabId)) return g;
					const selection = g.selectedTabIds ?? (g.activeTabId != null ? [g.activeTabId] : []);
					// 仅一项选中时不取消（不取消最后一个选中）
					if (selection.length <= 1) return g;
					const next = computeUnselectEditor(selection, tabId);
					const activeChanged = next.activeTabId !== g.activeTabId;
					return {
						...g,
						selectedTabIds: next.selection,
						activeTabId: activeChanged ? next.activeTabId : g.activeTabId,
						mru: activeChanged ? [next.activeTabId, ...g.mru.filter((t) => t !== next.activeTabId)] : g.mru,
					};
				})
			);
		},
		[setGroups]
	);

	return { stickTab, unstickTab, getSelection, toggleSelection, rangeSelection, clearSelection, unselectTab };
}

/** 关闭 tab 的 sticky 集合清理（re-export：供移除链路调用） */
export { computeStickyCloseCleanup };
