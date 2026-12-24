/** useEditorDropExplorerWiring — 编辑器区接收资源管理器/Open Editors 拖出投放接线 */

import { useCallback, useMemo } from 'react';
import type { EditorGroupsCoreApi } from '../../../../../agent-chat/src/hooks/useEditorGroups';
import { EXTERNAL_ROOT_KEY } from '../../../../../agent-chat/src/utils/workspaceFolders';
import type { OpenFileInTab } from './explorerWiringCore';

/** 拖出投放接线入参 */
export type UseEditorDropExplorerWiringParams = {
	/** 编辑器分组 API */
	editorGroupsApi: EditorGroupsCoreApi;
	/** 打开标签 */
	openFileInTab: OpenFileInTab;
	/** 按绝对路径打开文件（命中归属根返回 true） */
	openFileFromAbsPath: (absPath: string, targetGroupId?: string) => boolean;
};

/** 拖出投放接线返回值 */
export type EditorDropExplorerWiringResult = {
	/** 树拖出到编辑器区投放 */
	handleEditorDropExplorerDragOut: (
		targetGroupId: string,
		zone: 'left' | 'right' | 'up' | 'down' | 'center',
		absPaths: string[],
	) => void;
	/** Open Editors 行拖出到编辑器区 */
	handleEditorDropOpenEditorsDragOut: (uris: string[], groupId: string) => void;
};

/** 编辑器区接收资源管理器拖出投放接线 */
export function useEditorDropExplorerWiring({
	editorGroupsApi,
	openFileInTab,
	openFileFromAbsPath,
}: UseEditorDropExplorerWiringParams): EditorDropExplorerWiringResult {
	/** 树拖出编辑器区投放 */
	const handleEditorDropExplorerDragOut = useCallback(
		(targetGroupId: string, zone: 'left' | 'right' | 'up' | 'down' | 'center', absPaths: string[]) => {
			if (absPaths.length === 0) {
				return;
			}
			/** 落点拆分：边缘命中先建同向组并激活 */
			let openTargetId = targetGroupId;
			if (zone !== 'center') {
				openTargetId = editorGroupsApi.addGroup(targetGroupId, zone, {});
			}
			if (openTargetId !== editorGroupsApi.activeGroupId) {
				editorGroupsApi.activateGroup(openTargetId);
			}
			for (const abs of absPaths) {
				// info 归属优先：工作区内/参考根内文件按普通 tab 打开（同文件双 tab 会共用同一模型）
				if (openFileFromAbsPath(abs, openTargetId)) {
					continue;
				}
				void openFileInTab(abs, undefined, undefined, {
					rootKey: EXTERNAL_ROOT_KEY,
					targetGroupId: openTargetId,
				});
			}
		},
		[editorGroupsApi, openFileInTab, openFileFromAbsPath],
	);

	/** Open Editors 行拖出到编辑器区：落点为组内中心 */
	const handleEditorDropOpenEditorsDragOut = useCallback(
		(uris: string[], groupId: string) => handleEditorDropExplorerDragOut(groupId, 'center', uris),
		[handleEditorDropExplorerDragOut],
	);

	return useMemo(
		() => ({ handleEditorDropExplorerDragOut, handleEditorDropOpenEditorsDragOut }),
		[handleEditorDropExplorerDragOut, handleEditorDropOpenEditorsDragOut],
	);
}
