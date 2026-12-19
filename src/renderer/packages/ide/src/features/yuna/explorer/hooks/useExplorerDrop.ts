/**
 * useExplorerDrop — 行/空白区放下编排：
 * 根重排分派、仓内移动/复制（二次门禁）、仓外导入委派、投放失败提示。
 */

import { useCallback, useRef, type DragEvent } from 'react';
import { buildExpandedKey, type ExplorerRow } from '../flattenRows';
import type { ExplorerPasteResult, WorkspaceExplorerActions } from '../types';
import {
	EXPLORER_DRAG_MIME,
	canDropInternalInto,
	getExplorerDragPayload,
	isExternalFilesDrag,
	isInternalExplorerDrag,
	movableDragItems,
	resolveExplorerDragPayload,
	setExplorerDragPayload,
	type ExplorerDragPayload,
} from '../../utils/explorerDropImport';
import { destDirForRow, parentRelOf, segmentIndexFromEvent } from './explorerDragTargets';
import type { ExplorerDropConfirmInfo } from './useExplorerDragDropTypes';
import type { ExplorerExternalDropRequest } from './useExplorerExternalDrop';

/** 移动布尔结果 → 结构化粘贴结果（失败项按整批未完成计，供统一提示） */
function moveFailureResult(ok: boolean, items: { rel: string }[]): ExplorerPasteResult {
	if (ok) {
		return { ok: true, moved: [], copied: [], failed: [] };
	}
	return { ok: false, moved: [], copied: [], failed: items.map((item) => item.rel) };
}

/** hook 参数 */
export type UseExplorerDropParams = {
	/** 是否启用拖拽 */
	enabled: boolean;
	/** 动作桥解析（按行所属根） */
	actionsOfRow: (row: ExplorerRow | null) => WorkspaceExplorerActions | null;
	/** 行所属根键解析 */
	rootKeyOfRow: (row: ExplorerRow | null) => string;
	/** 只读判定 */
	isReadonlyRel?: (rootKey: string, rel: string, isDir: boolean) => boolean;
	/** 投放落点展示名 */
	describeDest?: (row: ExplorerRow | null) => string;
	/** 投放前确认 */
	beforeDrop?: (info: ExplorerDropConfirmInfo) => Promise<boolean>;
	/** 根重排插入位置镜像 */
	dropPositionRef: { current: 'before' | 'after' };
	/** 设置投放高亮行键 */
	setDropTargetKey: (key: string | null) => void;
	/** 设置根重排插入线 */
	setDropIndicator: (v: { key: string; position: 'before' | 'after' } | null) => void;
	/** 清除悬停自动展开计时 */
	clearHover: () => void;
	/** 停止边缘自动滚动 */
	stopAutoScroll: () => void;
	/** 复原本次拖拽自动展开的目录 */
	restoreAutoExpanded: (preserveKeys?: ReadonlySet<string>) => void;
	/** 投放成功后展开目标目录及祖先链 */
	expandDest: (rootKey: string, dest: string) => void;
	/** 手动刷新 */
	refresh: () => void;
	/** 投放失败提示 */
	notifyPasteFailure: (kind: 'copy' | 'move', result: ExplorerPasteResult) => void;
	/** 解析可重排目标根键 */
	resolveRootReorderTarget: (payload: ExplorerDragPayload, row: ExplorerRow | null) => string | null;
	/** 确认后执行根重排 */
	runRootReorder: (sourceRootKey: string, targetRootKey: string, position: 'before' | 'after') => void;
	/** 执行仓外导入 */
	runExternalDrop: (req: ExplorerExternalDropRequest) => void;
};

/**
 * 放下编排 hook。
 * @param p 动作桥/视觉状态/重排与仓外导入委派
 * @returns 放下事件处理器
 */
export function useExplorerDrop(p: UseExplorerDropParams): (e: DragEvent, row: ExplorerRow | null) => void {
	const {
		enabled,
		beforeDrop,
		clearHover,
		stopAutoScroll,
		restoreAutoExpanded,
		expandDest,
		refresh,
		notifyPasteFailure,
		resolveRootReorderTarget,
		runRootReorder,
		runExternalDrop,
	} = p;
	/** 参数快照（事件回调读最新值） */
	const latestRef = useRef(p);
	latestRef.current = p;

	return useCallback(
		(e: DragEvent, row: ExplorerRow | null) => {
			const { actionsOfRow, rootKeyOfRow, isReadonlyRel, describeDest, dropPositionRef, setDropTargetKey, setDropIndicator } =
				latestRef.current;
			e.preventDefault();
			e.stopPropagation();
			const segmentIndex = segmentIndexFromEvent(e);
			const dest = destDirForRow(row, segmentIndex);
			const currentRootKey = rootKeyOfRow(row);
			const actions = actionsOfRow(row);
			clearHover();
			stopAutoScroll();
			// 投放目标及其祖先链保留展开：先复原本次自动展开的其余目录，避免投放后目标被折叠
			const preserveKeys = new Set<string>();
			if (dest !== '') {
				const segments = dest.split('/').filter(Boolean);
				preserveKeys.add(buildExpandedKey(currentRootKey, ''));
				segments.forEach((_, index) => {
					preserveKeys.add(buildExpandedKey(currentRootKey, segments.slice(0, index + 1).join('/')));
				});
			}
			restoreAutoExpanded(preserveKeys);
			setDropTargetKey(null);
			// 只读目标目录拒绝投放（拖拽链路二次门禁）
			if (currentRootKey && isReadonlyRel?.(currentRootKey, dest, true)) {
				return;
			}
			if (!enabled || !actions) {
				return;
			}
			const dt = e.dataTransfer;
			const types = Array.from(dt.types);
			const internal = isInternalExplorerDrag(types);
			// 根重排投放（不进入文件移动链路）；载荷优先模块在途，缺失时回退 dataTransfer 文本（跨窗口）
			if (internal) {
				const rootPayload = resolveExplorerDragPayload(getExplorerDragPayload(), dt.getData(EXPLORER_DRAG_MIME));
				if (rootPayload?.isRoot) {
					setExplorerDragPayload(null);
					clearHover();
					setDropTargetKey(null);
					setDropIndicator(null);
					const targetRootKey = resolveRootReorderTarget(rootPayload, row);
					if (targetRootKey) {
						runRootReorder(rootPayload.rootKey, targetRootKey, dropPositionRef.current);
					}
					return;
				}
			}
			/** 压缩链命中段（未命中或缺省索引时为 null） */
			const hitSegment =
				row && segmentIndex !== undefined && segmentIndex >= 0 && segmentIndex < row.trail.length
					? row.trail[segmentIndex]
					: null;
			/** 落点展示名（压缩链命中段优先展示真实段路径，否则沿用行语义） */
			const destLabel =
				hitSegment && hitSegment.kind === 'dir'
					? hitSegment.rel || hitSegment.name
					: describeDest?.(row) ?? (dest || currentRootKey);
			/** 修饰键按下时复制，否则移动 */
			const copyMode = e.ctrlKey || e.metaKey || e.altKey;
			if (internal) {
				// info 在途载荷必须在事件冒泡到 window 兜底清理前同步读取；缺失时从 dataTransfer 文本解析（跨窗口）
				const payload = resolveExplorerDragPayload(getExplorerDragPayload(), dt.getData(EXPLORER_DRAG_MIME));
				setExplorerDragPayload(null);
				if (!payload || row?.isTruncationMarker) {
					return;
				}
				// info 二次门禁（与 dragover 判定同口径）：兜底拦截跨根投放与目录拖进自身/子目录
				if (
					!canDropInternalInto({
						payload,
						destDirRel: dest,
						rootKey: currentRootKey,
						parentRelOf,
						copy: copyMode,
					})
				) {
					return;
				}
				const items = movableDragItems(payload, dest, parentRelOf, copyMode);
				if (items.length === 0) {
					return;
				}
				void (async () => {
					const okConfirm = beforeDrop
						? await beforeDrop({
								mode: copyMode ? 'copy' : 'move',
								destLabel,
								destRel: dest,
								count: items.length,
								segmentIndex,
						  })
						: true;
					if (!okConfirm) {
						return;
					}
					// info 复制走结构化粘贴结果；移动复用布尔结果，失败统一走提示通道
					const result: ExplorerPasteResult = copyMode
						? await actions.pasteEntries(dest, 'copy', items, {})
						: moveFailureResult(await actions.moveEntries(dest, items), items);
					if (result.ok) {
						expandDest(currentRootKey, dest);
						refresh();
						return;
					}
					notifyPasteFailure(copyMode ? 'copy' : 'move', result);
				})();
				return;
			}
			if (isExternalFilesDrag(types)) {
				runExternalDrop({ files: Array.from(dt.files ?? []), dest, rootKey: currentRootKey, destLabel, actions, segmentIndex });
			}
		},
		[
			enabled,
			beforeDrop,
			clearHover,
			stopAutoScroll,
			restoreAutoExpanded,
			expandDest,
			refresh,
			notifyPasteFailure,
			resolveRootReorderTarget,
			runRootReorder,
			runExternalDrop,
		],
	);
}
