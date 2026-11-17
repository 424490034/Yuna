/**
 * groupDropEvents：组容器拖放事件处理器工厂（dragover/dragleave/drop 分流）。
 * 拖拽来源判定与 dropEffect 决策复用 groupDropHandlers 纯函数；本文件只做事件装配。
 */

import { computeDropZone, type DropZone } from '../useEditorDropTarget';
import {
	detectGroupDragSource,
	dragOverEffectFor,
	materializeExternalFiles,
	parseEditorTabDrop,
	parseUriListDrop,
} from './groupDropHandlers';

/** 事件处理器直通（工厂返回值由宿主 useMemo 包裹，无独立缓存需求） */
function memoHandler<T extends (e: React.DragEvent) => void>(fn: T): T {
	return fn;
}

/** 组容器拖放回调集合（宿主可接线能力） */
export interface GroupDropEventCallbacks {
	/** 跨组拖放（标签载荷） */
	onDropIntoGroup?: (
		sourceGroupId: string,
		tabId: string,
		targetGroupId: string,
		zone: DropZone,
		copy: boolean
	) => void;
	/** 系统文件/文件夹拖入 */
	onDropExternalFiles?: (
		targetGroupId: string,
		zone: DropZone,
		dropped: { files: File[]; directories: File[] }
	) => void;
	/** 资源管理器树拖出开档 */
	onDropExplorerDragOut?: (targetGroupId: string, zone: DropZone, absPaths: string[]) => void;
	/** 已打开编辑器行拖出开档 */
	onDropOpenEditorsDragOut?: (uris: string[], targetGroupId: string) => void;
}

/** 工厂入参 */
export interface GroupDropEventParams extends GroupDropEventCallbacks {
	/** 目标组 id */
	groupId: string;
	/** 默认拆分方向 */
	sideBySideDirection: 'right' | 'down';
	/** overlay 状态投影的 dragover/dragend（本编辑器 tab/组拖拽通道） */
	onOverlayDragOver: (e: React.DragEvent) => void;
	/** overlay 清理（drop 前后统一调用） */
	onOverlayDispose: () => void;
}

/** 工厂返回（挂载到组容器的三个处理器） */
export interface GroupDropEventHandlers {
	/** 容器 onDragOver */
	onDragOver: (e: React.DragEvent) => void;
	/** 容器 onDrop */
	onDrop: (e: React.DragEvent) => void;
}

/**
 * 组容器拖放事件工厂：
 * dragover 按来源分流（本编辑器载荷走 overlay 投影，其余按接线能力决策 dropEffect）；
 * drop 按 zone（边缘拆分/中部并入）与来源分发到宿主回调，dataTransfer 只在事件内读取。
 */
export function createGroupDropEventHandlers({
	groupId,
	sideBySideDirection,
	onOverlayDragOver,
	onOverlayDispose,
	onDropIntoGroup,
	onDropExternalFiles,
	onDropExplorerDragOut,
	onDropOpenEditorsDragOut,
}: GroupDropEventParams): GroupDropEventHandlers {
	/** dragover 分流：来源判定 → dropEffect 决策 → overlay 状态更新 */
	const onDragOver = memoHandler(
		(e: React.DragEvent) => {
			const types = Array.from(e.dataTransfer.types);
			const source = detectGroupDragSource(types);
			// 本编辑器 tab/组拖拽走 overlay 投影（Alt 反转在投影 hook 内判定）
			if (source === 'editorTab' || source === 'editorGroup') {
				onOverlayDragOver(e);
				e.dataTransfer.dropEffect = e.ctrlKey ? 'copy' : 'move';
				return;
			}
			const wired =
				(source === 'explorerTree' && onDropExplorerDragOut != null) ||
				(source === 'openEditors' && onDropOpenEditorsDragOut != null) ||
				(source === 'externalFiles' && onDropExternalFiles != null);
			const effect = dragOverEffectFor(source, wired);
			if (effect == null) return;
			e.preventDefault();
			e.dataTransfer.dropEffect = effect;
		}
	);

	/** drop 分流：命中分区（边缘=拆分承载，中部=并入）× 来源分发 */
	const onDrop = memoHandler(
		(e: React.DragEvent) => {
			const rect = e.currentTarget.getBoundingClientRect();
			const zone = computeDropZone(
				{ x: e.clientX - rect.left, y: e.clientY - rect.top },
				{ width: rect.width, height: rect.height },
				sideBySideDirection,
				e.altKey
			);
			const source = detectGroupDragSource(Array.from(e.dataTransfer.types));
			// 树拖出开档：uri-list 批次上抛（数据必须在 drop 事件内读取）
			if (source === 'explorerTree' && onDropExplorerDragOut) {
				const absPaths = parseUriListDrop(e.dataTransfer);
				if (absPaths.length === 0) return;
				e.preventDefault();
				e.stopPropagation();
				onOverlayDispose();
				onDropExplorerDragOut(groupId, zone, absPaths);
				return;
			}
			// 已打开编辑器行拖出开档（未接线/空批次时仅吞掉投放）
			if (source === 'openEditors') {
				const uris = parseUriListDrop(e.dataTransfer);
				e.preventDefault();
				e.stopPropagation();
				onOverlayDispose();
				if (onDropOpenEditorsDragOut && uris.length > 0) {
					onDropOpenEditorsDragOut(uris, groupId);
				}
				return;
			}
			if (source === 'externalFiles' && onDropExternalFiles) {
				const dropped = materializeExternalFiles(e.dataTransfer);
				if (dropped.files.length === 0 && dropped.directories.length === 0) return;
				e.preventDefault();
				e.stopPropagation();
				onOverlayDispose();
				onDropExternalFiles(groupId, zone, dropped);
				return;
			}
			if (source === 'editorTab' && onDropIntoGroup) {
				const payload = parseEditorTabDrop(e.dataTransfer);
				if (!payload) return;
				e.preventDefault();
				e.stopPropagation();
				onOverlayDispose();
				onDropIntoGroup(payload.groupId, payload.tabId, groupId, zone, e.ctrlKey);
				return;
			}
			if (source === 'editorGroup') {
				// 组整拖拽：投放通道保留（上层 glue 落组移动/合并/拆分命令）
				e.preventDefault();
				e.stopPropagation();
				onOverlayDispose();
			}
		}
	);

	return { onDragOver, onDrop };
}
