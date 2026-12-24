/** useOpenEditorsWiring — Open Editors 分组映射与行/组级动作接线 */

import { useCallback, useMemo, useRef, useState } from 'react';
import type { TFunction } from '../../../../../agent-chat/src/i18n';
import type { EditorTab } from '../../../../../agent-chat/src/components/editor/EditorTabBar';
import type { EditorGroupsCoreApi } from '../../../../../agent-chat/src/hooks/useEditorGroups';
import type { OpenEditorsExternalDropPayload } from '../../../../../agent-chat/src/explorer/openEditorsDrag';
import {
	pickSavableTabs,
	reorderIndexForDrop,
	type OpenEditorsGroup,
} from '../../../../../agent-chat/src/explorer/openEditorsCore';
import { buildOpenEditorGroups } from './explorerWiringCore';

/** Open Editors 接线入参 */
export type UseOpenEditorsWiringParams = {
	/** 编辑器分组 API */
	editorGroupsApi: EditorGroupsCoreApi;
	/** 已打开标签池 */
	openTabs: EditorTab[];
	/** 文案函数 */
	t: TFunction;
	/** 组内激活标签 */
	onSelectTabInGroup: (groupId: string, tabId: string) => void;
	/** 组内关闭标签 */
	onCloseTabInGroup: (groupId: string, tabId: string) => void;
	/** 组内批量关闭（走关闭链） */
	closeTabsInGroupViaCloseChain: (groupId: string, targetIds: readonly string[]) => void;
	/** 保存全部（仅待保存集合） */
	onSaveAllOpenEditors: (tabs: readonly EditorTab[]) => Promise<void>;
	/** 树/Open Editors 行拖出到编辑器区 */
	handleEditorDropExplorerDragOut: (
		targetGroupId: string,
		zone: 'left' | 'right' | 'up' | 'down' | 'center',
		absPaths: string[],
	) => void;
};

/** Open Editors 接线返回值 */
export type OpenEditorsWiringResult = {
	onActivateOpenEditor: (tabId: string) => void;
	onCloseOpenEditor: (tabId: string) => void;
	onCloseAllOpenEditors: (tabIds: readonly string[]) => void;
	onReorderOpenEditors: (fromTabId: string, toTabId: string, position: 'before' | 'after') => void;
	openEditorGroups: readonly OpenEditorsGroup[] | undefined;
	onSaveOpenEditorGroup: (groupId: string) => void;
	savingOpenEditorGroupId: string | null;
	onCloseOpenEditorGroup: (groupId: string) => void;
	closingOpenEditorGroupId: string | null;
	onUnpinOpenEditor: (tabId: string) => void;
	onDropOpenEditorsExternal: (payload: OpenEditorsExternalDropPayload) => void;
};

/** Open Editors 分组映射与行/组级动作接线 */
export function useOpenEditorsWiring({
	editorGroupsApi,
	openTabs,
	t,
	onSelectTabInGroup,
	onCloseTabInGroup,
	closeTabsInGroupViaCloseChain,
	onSaveAllOpenEditors,
	handleEditorDropExplorerDragOut,
}: UseOpenEditorsWiringParams): OpenEditorsWiringResult {
	/** 正在保存的分组 id */
	const [savingOpenEditorGroupId, setSavingOpenEditorGroupId] = useState<string | null>(null);
	/** 组保存防重入标记 */
	const savingOpenEditorGroupRef = useRef(false);
	/** 正在关闭的分组 id */
	const [closingOpenEditorGroupId, setClosingOpenEditorGroupId] = useState<string | null>(null);
	/** 组关闭防重入标记 */
	const closingOpenEditorGroupRef = useRef(false);

	/** 按标签定位所属分组后激活 */
	const onActivateOpenEditor = useCallback(
		(tabId: string) => {
			const group = editorGroupsApi.groups.find((g) => g.tabIds.includes(tabId));
			if (group) {
				onSelectTabInGroup(group.id, tabId);
			}
		},
		[editorGroupsApi.groups, onSelectTabInGroup],
	);

	/** 按标签定位所属分组后关闭 */
	const onCloseOpenEditor = useCallback(
		(tabId: string) => {
			const group = editorGroupsApi.groups.find((g) => g.tabIds.includes(tabId));
			if (group) {
				onCloseTabInGroup(group.id, tabId);
			}
		},
		[editorGroupsApi.groups, onCloseTabInGroup],
	);

	/** 关闭全部：逐 tab 走关闭链 */
	const onCloseAllOpenEditors = useCallback(
		(tabIds: readonly string[]) => {
			for (const tabId of tabIds) {
				onCloseOpenEditor(tabId);
			}
		},
		[onCloseOpenEditor],
	);

	/** 行拖拽组内重排 */
	const onReorderOpenEditors = useCallback(
		(fromTabId: string, toTabId: string, position: 'before' | 'after') => {
			const group = editorGroupsApi.groups.find((g) => g.tabIds.includes(toTabId));
			if (!group) {
				return;
			}
			const toIndex = reorderIndexForDrop(group.tabIds, fromTabId, toTabId, position);
			if (toIndex != null) {
				editorGroupsApi.reorderTabInGroup(group.id, fromTabId, toIndex);
			}
		},
		[editorGroupsApi],
	);

	/** 多分组数据（仅多组时启用分组视图） */
	const openEditorGroups = useMemo(
		() => buildOpenEditorGroups(editorGroupsApi.groups, t),
		[editorGroupsApi.groups, t],
	);

	/** 保存分组：组内待保存标签逐个落盘 */
	const onSaveOpenEditorGroup = useCallback(
		(groupId: string) => {
			if (savingOpenEditorGroupRef.current) {
				return;
			}
			const group = editorGroupsApi.getGroup(groupId);
			if (!group) {
				return;
			}
			const savable = pickSavableTabs(openTabs.filter((tab) => group.tabIds.includes(tab.id)));
			if (savable.length === 0) {
				return;
			}
			savingOpenEditorGroupRef.current = true;
			setSavingOpenEditorGroupId(groupId);
			void onSaveAllOpenEditors(savable).finally(() => {
				savingOpenEditorGroupRef.current = false;
				setSavingOpenEditorGroupId(null);
			});
		},
		[editorGroupsApi, openTabs, onSaveAllOpenEditors],
	);

	/** 关闭分组：组内标签逐个走关闭链 */
	const onCloseOpenEditorGroup = useCallback(
		(groupId: string) => {
			if (closingOpenEditorGroupRef.current) {
				return;
			}
			const group = editorGroupsApi.getGroup(groupId);
			if (!group) {
				return;
			}
			closingOpenEditorGroupRef.current = true;
			setClosingOpenEditorGroupId(groupId);
			void Promise.resolve()
				.then(() => closeTabsInGroupViaCloseChain(groupId, group.tabIds))
				.finally(() => {
					closingOpenEditorGroupRef.current = false;
					setClosingOpenEditorGroupId(null);
				});
		},
		[editorGroupsApi, closeTabsInGroupViaCloseChain],
	);

	/** 固定预览标签 */
	const onUnpinOpenEditor = useCallback(
		(tabId: string) => {
			const group = editorGroupsApi.groups.find((g) => g.tabIds.includes(tabId));
			if (group) {
				editorGroupsApi.keepEditor(group.id, tabId);
			}
		},
		[editorGroupsApi],
	);

	/** 外部文件拖入 Open Editors：落点为组中心 */
	const onDropOpenEditorsExternal = useCallback(
		(payload: OpenEditorsExternalDropPayload) => {
			if (!payload.uris || payload.uris.length === 0) {
				return;
			}
			handleEditorDropExplorerDragOut(
				payload.groupId ?? editorGroupsApi.activeGroupId,
				'center',
				payload.uris,
			);
		},
		[handleEditorDropExplorerDragOut, editorGroupsApi],
	);

	return useMemo(
		() => ({
			onActivateOpenEditor,
			onCloseOpenEditor,
			onCloseAllOpenEditors,
			onReorderOpenEditors,
			openEditorGroups,
			onSaveOpenEditorGroup,
			savingOpenEditorGroupId,
			onCloseOpenEditorGroup,
			closingOpenEditorGroupId,
			onUnpinOpenEditor,
			onDropOpenEditorsExternal,
		}),
		[
			onActivateOpenEditor,
			onCloseOpenEditor,
			onCloseAllOpenEditors,
			onReorderOpenEditors,
			openEditorGroups,
			onSaveOpenEditorGroup,
			savingOpenEditorGroupId,
			onCloseOpenEditorGroup,
			closingOpenEditorGroupId,
			onUnpinOpenEditor,
			onDropOpenEditorsExternal,
		],
	);
}
