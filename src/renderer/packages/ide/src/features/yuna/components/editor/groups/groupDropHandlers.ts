/**
 * groupDropHandlers：组容器拖放事件分流（纯辅助）。
 * 拖拽来源判定：本编辑器 tab 拖拽 / 组整拖拽 / 资源管理器树拖出 / 已打开编辑器行拖出 / 系统文件。
 */

import {
	DROP_MIME,
	parseDropPayload,
} from '../useEditorDropTarget';
import { collectExternalDropEntries, splitExternalDropEntries } from '../../../utils/editorExternalDrop';
import {
	isExplorerDragOutDrag,
	isExternalFilesDrag,
	parseFileUriList,
	URI_LIST_MIME,
} from '../../../../../../../agent-chat/src/utils/explorerDropImport';
import { isOpenEditorsDragOutDrag } from '../../../../../../../agent-chat/src/explorer/openEditorsDrag';

/** 拖拽来源枚举 */
export type GroupDragSource =
	| 'editorTab'
	| 'editorGroup'
	| 'explorerTree'
	| 'openEditors'
	| 'externalFiles'
	| 'none';

/** 按事件 dataTransfer 类型判定拖拽来源 */
export function detectGroupDragSource(types: readonly string[]): GroupDragSource {
	if (isExplorerDragOutDrag([...types])) return 'explorerTree';
	if (isOpenEditorsDragOutDrag([...types])) return 'openEditors';
	if (types.includes('application/x-yuna-editor-group')) return 'editorGroup';
	if (types.includes(DROP_MIME)) return 'editorTab';
	if (isExternalFilesDrag([...types])) return 'externalFiles';
	return 'none';
}

/** dragover 阶段的 dropEffect 决策（返回 null=不 preventDefault，走浏览器默认） */
export function dragOverEffectFor(source: GroupDragSource, wired: boolean): 'copy' | 'move' | 'none' | null {
	switch (source) {
		case 'explorerTree':
			return 'copy';
		case 'openEditors':
			return wired ? 'copy' : 'none';
		case 'externalFiles':
			return wired ? 'copy' : 'none';
		case 'editorGroup':
		case 'editorTab':
			return 'move';
		default:
			return null;
	}
}

/** drop 阶段解析本编辑器标签载荷（非本类拖拽返回 null） */
export function parseEditorTabDrop(dataTransfer: DataTransfer): { groupId: string; tabId: string } | null {
	const raw = dataTransfer.getData(DROP_MIME);
	return raw ? parseDropPayload(raw) : null;
}

/** drop 阶段物化系统文件批次（必须在 drop 事件内读取 dataTransfer） */
export function materializeExternalFiles(dataTransfer: DataTransfer): { files: File[]; directories: File[] } {
	return splitExternalDropEntries(collectExternalDropEntries(dataTransfer));
}

/** drop 阶段解析 uri-list 绝对路径批次 */
export function parseUriListDrop(dataTransfer: DataTransfer): string[] {
	return parseFileUriList(dataTransfer.getData(URI_LIST_MIME));
}
