/**
 * useOpenEditorsDrag — 「已打开的编辑器」行拖拽重排编排：
 * 持有悬停指示线状态（tab id + 落点），行级 drag 事件回调只操作事件对象，
 * 投放时计算组内插入下标并经 onReorder 上抛（重排纯逻辑见 openEditorsCore）。
 */

import { useCallback, useState, type DragEvent } from 'react';
import { reorderIndexForDrop, type OpenEditorsDropPosition } from './openEditorsCore';
import {
	acceptOpenEditorsDrop,
	beginOpenEditorsTabDrag,
	endOpenEditorsTabDrag,
	hoverPositionFor,
	type OpenEditorsExternalDropPayload,
} from './openEditorsDrag';
import { parseFileUriList, URI_LIST_MIME } from '../utils/explorerDropImport';

/** hook 参数 */
export interface UseOpenEditorsDragParams {
	/** 当前渲染顺序的 tab id 序列（重排下标计算输入） */
	tabIds: readonly string[];
	/** 组内重排上抛（来源 tab 落到目标 tab 前/后） */
	onReorder: (fromTabId: string, toTabId: string, position: OpenEditorsDropPosition) => void;
	/** 是否允许行间重排（分组视图与非编辑器顺序模式下禁用；拖出开档不受此限制） */
	reorderEnabled: boolean;
	/** 来源 tab 的绝对路径解析（拖出到编辑器区开档的 uri-list 数据源；缺省不写 uri-list） */
	resolveAbsPath?: (tabId: string) => string | null;
	/** 外部文件投放上抛（缺省仅阻止默认，不开档） */
	onDropExternal?: (payload: OpenEditorsExternalDropPayload) => void;
	/** OS 文件绝对路径兜底解析（uri-list 缺失时用；缺省忽略文件项） */
	resolveDroppedFilePath?: (file: File) => string | null;
}

/** hook 返回：指示线状态 + 行级 drag 事件回调集 */
export interface UseOpenEditorsDragResult {
	/** 拖拽悬停目标（null = 无悬停） */
	dropTarget: { tabId: string; position: OpenEditorsDropPosition } | null;
	/** 行拖拽开始 */
	handleDragStart: (e: DragEvent, tabId: string) => void;
	/** 行拖拽悬停（groupId 用于外部投放定位分组） */
	handleDragOver: (e: DragEvent, tabId: string, groupId?: string) => void;
	/** 行拖拽离开 */
	handleDragLeave: (e: DragEvent, tabId: string) => void;
	/** 行投放（groupId 用于外部投放定位分组） */
	handleDrop: (e: DragEvent, toTabId: string, groupId?: string) => void;
	/** 行拖拽结束 */
	handleDragEnd: () => void;
}

/**
 * 行拖拽重排编排 hook。
 * @param params tab 序列与重排回调
 */
export function useOpenEditorsDrag(params: UseOpenEditorsDragParams): UseOpenEditorsDragResult {
	const { tabIds, onReorder, reorderEnabled, resolveAbsPath, onDropExternal, resolveDroppedFilePath } = params;
	/** 拖拽悬停目标（tab id + 落点，驱动指示线；null = 无悬停） */
	const [dropTarget, setDropTarget] = useState<{ tabId: string; position: OpenEditorsDropPosition } | null>(null);

	/** 拖拽开始：登记来源 tab 与拖出开档载荷（重排关闭时仍允许拖出开档） */
	const handleDragStart = useCallback(
		(e: DragEvent, tabId: string) => {
			beginOpenEditorsTabDrag(e.nativeEvent, {
				fromTabId: tabId,
				absPath: resolveAbsPath ? resolveAbsPath(tabId) : null,
				reorder: reorderEnabled,
			});
		},
		[reorderEnabled, resolveAbsPath],
	);

	/** 拖拽悬停：外部文件恒可投放；内部重排仅在启用时高亮插前/插后 */
	const handleDragOver = useCallback(
		(e: DragEvent, tabId: string) => {
			const types = Array.from(e.dataTransfer.types);
			const acceptance = acceptOpenEditorsDrop(types);
			if (acceptance === 'reject') {
				return;
			}
			if (acceptance === 'external') {
				// info 外部文件仅给出可投放反馈，不开档（开档在 drop 阶段交上层）；阻止冒泡防侧栏空白区误判
				e.preventDefault();
				e.stopPropagation();
				e.dataTransfer.dropEffect = 'copy';
				return;
			}
			if (!reorderEnabled) {
				return;
			}
			e.preventDefault();
			e.stopPropagation();
			e.dataTransfer.dropEffect = 'move';
			const position = hoverPositionFor(e.nativeEvent, e.currentTarget);
			setDropTarget((prev) => (prev?.tabId === tabId && prev.position === position ? prev : { tabId, position }));
		},
		[reorderEnabled],
	);

	/** 拖离行：清除本行指示线（子元素间移动不误清） */
	const handleDragLeave = useCallback((e: DragEvent, tabId: string) => {
		if (e.currentTarget.contains(e.relatedTarget as Node)) {
			return;
		}
		setDropTarget((prev) => (prev?.tabId === tabId ? null : prev));
	}, []);

	/** 投放：外部文件交上层开档；内部拖拽计算组内插入下标并回调重排 */
	const handleDrop = useCallback(
		(e: DragEvent, toTabId: string, groupId?: string) => {
			const acceptance = acceptOpenEditorsDrop(Array.from(e.dataTransfer.types));
			if (acceptance === 'reject') {
				return;
			}
			// info 内部重排禁用时不接受投放（分组视图与非编辑器顺序模式）
			if (acceptance === 'internal' && !reorderEnabled) {
				return;
			}
			e.preventDefault();
			// info 本行承担投放后阻止冒泡，避免侧栏空白区同时按追加参考根处理
			e.stopPropagation();
			setDropTarget(null);
			if (acceptance === 'external') {
				const uris = parseFileUriList(e.dataTransfer.getData(URI_LIST_MIME));
				// info uri-list 缺失时用 OS 文件对象兜底解析绝对路径；解析不到的文件项忽略
				let resolvedUris = uris;
				if (resolvedUris.length === 0) {
					const fallbackPaths: string[] = [];
					for (const file of Array.from(e.dataTransfer.files ?? [])) {
						const abs = resolveDroppedFilePath?.(file) ?? null;
						if (abs) {
							fallbackPaths.push(abs);
						}
					}
					resolvedUris = fallbackPaths;
					// 有文件但一个都解析不到：忽略本次投放，不伪造空载荷
					if (resolvedUris.length === 0 && (e.dataTransfer.files?.length ?? 0) > 0) {
						return;
					}
				}
				// 无任何可用路径时忽略（来源标记存在但无路径可开档）
				if (resolvedUris.length === 0) {
					return;
				}
				onDropExternal?.({
					uris: resolvedUris,
					...(groupId ? { groupId } : {}),
				});
				return;
			}
			const fromTabId = endOpenEditorsTabDrag(e.nativeEvent);
			if (!fromTabId) {
				return;
			}
			const position = hoverPositionFor(e.nativeEvent, e.currentTarget);
			const toIndex = reorderIndexForDrop(tabIds, fromTabId, toTabId, position);
			if (toIndex != null) {
				onReorder(fromTabId, toTabId, position);
			}
		},
		[reorderEnabled, onDropExternal, onReorder, tabIds, resolveDroppedFilePath],
	);

	/** 拖拽结束：复位指示线 */
	const handleDragEnd = useCallback(() => setDropTarget(null), []);

	return { dropTarget, handleDragStart, handleDragOver, handleDragLeave, handleDrop, handleDragEnd };
}
