/**
 * 编辑器批量关闭目标筛选（纯函数）。
 * 只负责算出「哪些 tab 要关」，实际关闭必须由 glue 走关闭链（脏确认 + tab 池清理 + 模型释放）。
 */
import type { EditorGroupModel } from '../../../../../agent-chat/src/hooks/useEditorGroups';

/** 取组内 pinned 集合（未登记时为空） */
function pinnedOf(g: EditorGroupModel): readonly string[] {
	return g.pinnedTabIds ?? [];
}

/** 关闭其他：关闭组内除锚点与 pinned 外的全部（右键菜单 Close Others） */
export function pickCloseOthersTargets(g: EditorGroupModel, anchorTabId: string): string[] {
	const pinned = pinnedOf(g);
	return g.tabIds.filter((t) => t !== anchorTabId && !pinned.includes(t));
}

/** 关闭右侧：关闭锚点右侧全部，pinned 保留（右键菜单 Close to the Right） */
export function pickCloseToTheRightTargets(g: EditorGroupModel, anchorTabId: string): string[] {
	const anchorIdx = g.tabIds.indexOf(anchorTabId);
	if (anchorIdx < 0) {
		return [];
	}
	const pinned = pinnedOf(g);
	return g.tabIds.filter((t, i) => i > anchorIdx && !pinned.includes(t));
}

/** 关闭全部：关闭组内除 pinned 外的全部（右键菜单 Close All） */
export function pickCloseAllTargets(g: EditorGroupModel): string[] {
	const pinned = pinnedOf(g);
	return g.tabIds.filter((t) => !pinned.includes(t));
}

/** 关闭已保存：仅关闭干净 tab（脏与 pinned 保留；右键菜单 / 标题栏 Close Saved） */
export function pickCloseSavedTargets(
	g: EditorGroupModel,
	isDirty: (tabId: string) => boolean,
): string[] {
	const pinned = pinnedOf(g);
	return g.tabIds.filter((t) => !isDirty(t) && !pinned.includes(t));
}

/** 关闭未修改：仅关闭干净 tab（pinned 不豁免；Ctrl+K U 语义） */
export function pickCloseUnmodifiedTargets(
	g: EditorGroupModel,
	isDirty: (tabId: string) => boolean,
): string[] {
	return g.tabIds.filter((t) => !isDirty(t));
}
