/**
 * useExplorerDragDrop — 资源管理器拖拽编排装配：行拖拽、投放目标与视觉状态组合。
 * 具体职责拆分到 hooks 子模块（边缘滚动/悬停展开/拖拽开始/拖入判定/放下/根重排/仓外导入）。
 */

import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { buildExpandedKey, type ExplorerRow } from './flattenRows';
import type { ExplorerPasteResult } from './types';
import { setExplorerDragPayload } from '../utils/explorerDropImport';
import { describePasteFailure } from './fsErrorText';
import { defaultT } from '../i18n';
import type { ExplorerDragDropBinding, UseExplorerDragDropParams } from './hooks/useExplorerDragDropTypes';
import { useExplorerDragAutoScroll } from './hooks/useExplorerDragAutoScroll';
import { useExplorerHoverAutoExpand } from './hooks/useExplorerHoverAutoExpand';
import { useExplorerRowDragStart } from './hooks/useExplorerRowDragStart';
import { useExplorerDragOver } from './hooks/useExplorerDragOver';
import { useExplorerDrop } from './hooks/useExplorerDrop';
import { useExplorerRootReorder } from './hooks/useExplorerRootReorder';
import { useExplorerExternalDrop } from './hooks/useExplorerExternalDrop';

export type { UseExplorerDragDropParams, ExplorerDragDropBinding } from './hooks/useExplorerDragDropTypes';

/**
 * 拖拽编排 hook。
 * @param p 参数（行/选择/动作桥/根键/shell/展开集/目录加载与刷新回调）
 * @returns 事件绑定与投放高亮键
 */
export function useExplorerDragDrop(p: UseExplorerDragDropParams): ExplorerDragDropBinding {
	const { rows, selection, actionsOfRow, rootKeyOfRow, shell, expanded, ensureDirLoaded, toggleDir, refresh } = p;
	/** 拖拽开关与确认回调快照 */
	const enabled = p.enabled !== false;
	const { onReorderRoots, reorderableRootKeys } = p;
	/** 行相对路径 → 绝对路径解析快照（拖拽开始读取） */
	const resolveAbsPathRef = useRef(p.resolveAbsPath);
	resolveAbsPathRef.current = p.resolveAbsPath;
	/** 失败提示通道与翻译函数快照 */
	const notifyErrorRef = useRef(p.notifyError);
	notifyErrorRef.current = p.notifyError;
	const tRef = useRef(p.t);
	tRef.current = p.t;
	/** 动作桥快照（拖拽开始按行所属根解析） */
	const actionsRef = useRef(actionsOfRow);
	actionsRef.current = actionsOfRow;
	/** 投放高亮行键（null 表示无；空白区映射到根行键） */
	const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);
	/** 根重排插入线状态 */
	const [dropIndicator, setDropIndicator] = useState<{ key: string; position: 'before' | 'after' } | null>(null);
	/** 根重排插入位置镜像（drop 阶段同步读取） */
	const dropPositionRef = useRef<'before' | 'after'>('before');
	/** 展开集合镜像（投放后展开目标时读取最新态，避免闭包过期） */
	const expandedRef = useRef(expanded);
	expandedRef.current = expanded;

	/** 行键 → 索引映射（dragStart 整批条目定位） */
	const keyIndex = useMemo(() => {
		const m = new Map<string, number>();
		rows.forEach((r, i) => m.set(r.key, i));
		return m;
	}, [rows]);

	/** 边缘自动滚动（dragover 维护，drop/dragend 停止） */
	const { updateAutoScroll, stopAutoScroll } = useExplorerDragAutoScroll({ scrollContainer: p.scrollContainer });
	/** 悬停自动展开与复原 */
	const { handleHover, clearHover, clearHoverForKey, restoreAutoExpanded } = useExplorerHoverAutoExpand({
		expanded,
		ensureDirLoaded,
		toggleDir,
	});

	/**
	 * 投放成功后展开目标目录及其祖先链（读最新展开镜像判定，已展开的跳过避免 toggle 收起）。
	 * 使用展开镜像而非渲染闭包：投放前复原自动展开时同批 toggle 尚未回写 props。
	 */
	const expandDest = useCallback(
		(rootKey: string, dest: string) => {
			if (dest === '') {
				return;
			}
			const segments = dest.split('/').filter(Boolean);
			const chain = segments.map((_, index) => segments.slice(0, index + 1).join('/'));
			chain.forEach((rel) => {
				if (!expandedRef.current.has(buildExpandedKey(rootKey, rel))) {
					toggleDir(rootKey, rel);
				}
			});
		},
		[toggleDir],
	);

	/**
	 * 投放失败提示（只读目标/只读源/源缺失/冲突分别给出专用文案）。
	 * @param kind 复制或移动
	 * @param result 结构化粘贴结果
	 */
	const notifyPasteFailure = useCallback((kind: 'copy' | 'move', result: ExplorerPasteResult) => {
		if (result.ok) {
			return;
		}
		const notify = notifyErrorRef.current;
		if (!notify) {
			return;
		}
		notify(describePasteFailure(tRef.current ?? defaultT, kind, result));
	}, []);

	/** 根重排目标解析与确认执行 */
	const { resolveTarget: resolveRootReorderTarget, runReorder: runRootReorder } = useExplorerRootReorder({
		onReorderRoots,
		reorderableRootKeys,
		beforeReorderRoots: p.beforeReorderRoots,
		onRootReorderSettled: p.onRootReorderSettled,
	});
	/** 仓外文件导入（冲突探测/覆盖确认/自动打开） */
	const { runExternalDrop } = useExplorerExternalDrop({
		shell,
		beforeDrop: p.beforeDrop,
		existingNamesOf: p.existingNamesOf,
		confirmOverwrite: p.confirmOverwrite,
		autoOpenDroppedFile: p.autoOpenDroppedFile,
		onOpenFile: p.onOpenFile,
		expandDest,
		refresh,
		onExternalImportSettled: p.onExternalImportSettled,
	});

	/** 行拖拽开始 */
	const onRowDragStart = useExplorerRowDragStart({
		enabled,
		selection,
		keyIndex,
		rows,
		onReorderRoots,
		reorderableRootKeys,
		resolveAbsPathRef,
		actionsRef,
	});
	/** 行/空白区拖入 */
	const onRowDragOver = useExplorerDragOver({
		enabled,
		actionsOfRow,
		rootKeyOfRow,
		isReadonlyRel: p.isReadonlyRel,
		setDropTargetKey,
		setDropIndicator,
		dropPositionRef,
		updateAutoScroll,
		clearHover,
		handleHover,
		resolveRootReorderTarget,
	});
	/** 行/空白区放下 */
	const onRowDrop = useExplorerDrop({
		enabled,
		actionsOfRow,
		rootKeyOfRow,
		isReadonlyRel: p.isReadonlyRel,
		describeDest: p.describeDest,
		beforeDrop: p.beforeDrop,
		dropPositionRef,
		setDropTargetKey,
		setDropIndicator,
		clearHover,
		stopAutoScroll,
		restoreAutoExpanded,
		expandDest,
		refresh,
		notifyPasteFailure,
		resolveRootReorderTarget,
		runRootReorder,
		runExternalDrop,
	});

	/** 重置全部投放视觉态（高亮/计时/自动展开复原/边缘滚动） */
	const resetDragVisual = useCallback(() => {
		clearHover();
		stopAutoScroll();
		restoreAutoExpanded();
		setDropTargetKey(null);
		setDropIndicator(null);
	}, [clearHover, restoreAutoExpanded, stopAutoScroll]);

	/** 拖离：行级清除本行高亮；容器级需确认真正离开树容器（子元素间移动不触发） */
	const onRowDragLeave = useCallback(
		(e: DragEvent, row: ExplorerRow | null) => {
			e.stopPropagation();
			if (row) {
				setDropTargetKey((prev) => (prev === row.key ? null : prev));
				setDropIndicator((prev) => (prev?.key === row.key ? null : prev));
				clearHoverForKey(row.key);
				return;
			}
			if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
				resetDragVisual();
			}
		},
		[clearHoverForKey, resetDragVisual],
	);

	/** 拖拽结束：清在途载荷与全部投放态（含未成功投放的情况） */
	const onDragEnd = useCallback(() => {
		setExplorerDragPayload(null);
		stopAutoScroll();
		resetDragVisual();
	}, [resetDragVisual, stopAutoScroll]);

	// 卸载时停止边缘自动滚动（防止帧循环泄漏）
	useEffect(() => stopAutoScroll, [stopAutoScroll]);

	// 拖拽在树外结束（窗口任意 dragend/drop）时兜底清理投放态与在途载荷，防止状态残留
	useEffect(() => {
		const clearDragState = () => {
			setExplorerDragPayload(null);
			resetDragVisual();
		};
		window.addEventListener('dragend', clearDragState);
		window.addEventListener('drop', clearDragState);
		return () => {
			window.removeEventListener('dragend', clearDragState);
			window.removeEventListener('drop', clearDragState);
		};
	}, [resetDragVisual]);

	return { dropTargetKey, dropIndicator, onRowDragStart, onRowDragOver, onRowDragLeave, onRowDrop, onDragEnd };
}
