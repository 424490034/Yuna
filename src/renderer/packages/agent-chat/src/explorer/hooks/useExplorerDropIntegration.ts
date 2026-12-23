/**
 * useExplorerDropIntegration — 资源管理器拖放接线（跨窗口载荷补全 + 拖拽编排 + 容器级事件）。
 * 树组件只把行/容器事件转交给本 hook，投放语义由 useExplorerDragDrop 承担。
 */

import React, { useCallback } from 'react';
import type { RefObject } from 'react';
import type { TFunction } from '../../i18n';
import type { ExplorerSelectionState } from '../behaviorTable';
import type { ExplorerRow } from '../flattenRows';
import type { ExplorerDropPending, ExplorerReorderPending } from '../components/ExplorerDropDialogs';
import type { ExplorerOverwritePending } from '../components/ExplorerImportDialogs';
import { useExplorerDragDrop, type ExplorerDragDropBinding } from '../useExplorerDragDrop';
import type { ExplorerDropConfirmInfo } from './useExplorerDragDropTypes';
import type { WorkspaceExplorerActions } from '../types';
import {
	EXPLORER_DRAG_MIME,
	getExplorerDragPayload,
	isInternalExplorerDrag,
	resolveExplorerDragPayload,
	setExplorerDragPayload,
} from '../../utils/explorerDropImport';

/** hook 参数 */
export type UseExplorerDropIntegrationParams = {
	/** 当前可见行 */
	rows: ExplorerRow[];
	/** 选择状态 */
	selection: ExplorerSelectionState;
	/** 按根解析动作集 */
	actionsOf: (rootKey: string | undefined) => WorkspaceExplorerActions | null;
	/** 无行上下文时的焦点根键 */
	focusRootKey: string;
	/** 渲染进程 shell API */
	shell: NonNullable<Window['yunaShell']> | undefined;
	/** 展开状态键集合 */
	expanded: ReadonlySet<string>;
	/** 懒加载目录 */
	ensureDirLoaded: (rootKey: string, rel: string) => Promise<void>;
	/** 切换目录展开 */
	toggleDir: (rootKey: string, rel: string) => void;
	/** 拖放链路刷新 */
	refreshForDrop: () => void;
	/** 拖拽开关 */
	enabled: boolean;
	/** 拖放确认开关 */
	confirmDragAndDrop: boolean;
	/** 打开拖放确认 */
	setPendingDrop: (pending: ExplorerDropPending | null) => void;
	/** 覆盖导入执行标记 */
	overwritingRef: RefObject<boolean>;
	/** 打开同名覆盖确认 */
	setPendingOverwrite: (pending: ExplorerOverwritePending | null) => void;
	/** 打开根重排确认 */
	setPendingReorder: (pending: ExplorerReorderPending | null) => void;
	/** 根重排执行包装 */
	onReorderRoots: (sourceRootKey: string, targetRootKey: string, position: 'before' | 'after') => Promise<void>;
	/** 仓外导入完成回调（覆盖确认弹窗确定性收口） */
	onExternalImportSettled?: (result: { ok: boolean }) => void;
	/** 根重排完成回调（重排确认弹窗确定性收口） */
	onRootReorderSettled?: (ok: boolean) => void;
	/** 可重排根键集合 */
	reorderableRootKeys?: readonly string[];
	/** 行相对路径 → 绝对路径 */
	resolveAbsPath?: (rootKey: string, relPath: string) => string | null;
	/** 只读 glob 判定 */
	isReadonlyByGlob: (rel: string, isDir: boolean) => boolean;
	/** 目录已有子项名集合查询 */
	childNamesOf: (rootKey: string, rel: string) => ReadonlySet<string>;
	/** 拖入单个文件后自动打开 */
	autoOpenDroppedFile: boolean;
	/** 文件打开回调 */
	onOpenFile: (rel: string, rootKey?: string, opts?: { pinned?: boolean; preserveFocus?: boolean }) => void;
	/** 树滚动容器 */
	containerRef: RefObject<HTMLDivElement | null>;
	/** 错误提示通道 */
	notifyError?: (msg: string) => void;
	/** 翻译函数 */
	t: TFunction;
};

/** hook 产出 */
export type ExplorerDropIntegration = {
	/** 拖拽编排绑定 */
	dnd: ExplorerDragDropBinding;
	/** 行/容器 dragover */
	handleRowDragOver: (e: React.DragEvent<Element>, row: ExplorerRow | null) => void;
	/** 行/容器 drop */
	handleRowDrop: (e: React.DragEvent<Element>, row: ExplorerRow | null) => void;
};

/**
 * 创建拖放接线（跨窗口载荷补全与容器事件委托）。
 * @param p 行数据、动作解析与确认回调
 */
export function useExplorerDropIntegration(p: UseExplorerDropIntegrationParams): ExplorerDropIntegration {
	const {
		actionsOf,
		focusRootKey,
		shell,
		expanded,
		ensureDirLoaded,
		toggleDir,
		refreshForDrop,
		enabled,
		confirmDragAndDrop,
		setPendingDrop,
		overwritingRef,
		setPendingOverwrite,
		setPendingReorder,
		onReorderRoots,
		onExternalImportSettled,
		onRootReorderSettled,
		reorderableRootKeys,
		resolveAbsPath,
		isReadonlyByGlob,
		childNamesOf,
		autoOpenDroppedFile,
		onOpenFile,
		containerRef,
		notifyError,
		t,
	} = p;

	/** 跨窗口投放：模块在途载荷缺失时从 dataTransfer 解析并回填，复用同窗口投放链路 */
	const ensureDropPayload = useCallback((e: React.DragEvent<Element>): void => {
		const dt = e.dataTransfer;
		if (getExplorerDragPayload() || !isInternalExplorerDrag(Array.from(dt.types))) {
			return;
		}
		const payload = resolveExplorerDragPayload(null, dt.getData(EXPLORER_DRAG_MIME));
		if (payload) {
			setExplorerDragPayload(payload);
		}
	}, []);

	/** 拖拽编排（仓内移动/仓外导入/投放高亮/悬停 500ms 自动展开；按行所属根解析动作与根键） */
	const dnd = useExplorerDragDrop({
		rows: p.rows,
		selection: p.selection,
		actionsOfRow: useCallback((row: ExplorerRow | null) => actionsOf(row?.node.rootKey), [actionsOf]),
		rootKeyOfRow: useCallback((row: ExplorerRow | null) => row?.node.rootKey ?? focusRootKey, [focusRootKey]),
		shell,
		expanded,
		ensureDirLoaded,
		toggleDir,
		refresh: refreshForDrop,
		enabled,
		describeDest: useCallback(
			(row: ExplorerRow | null) =>
				row
					? row.node.kind === 'dir'
						? row.node.rel || row.node.name
						: row.node.parent?.rel || row.node.parent?.name || ''
					: t('app.explorerWorkspaceSection'),
			[t],
		),
		beforeDrop: useCallback(
			(info: ExplorerDropConfirmInfo) =>
				new Promise<boolean>((resolve) => {
					// 已通过同名覆盖确认：不再重复弹二次拖放确认
					if (overwritingRef.current) {
						resolve(true);
						return;
					}
					if (!confirmDragAndDrop) {
						resolve(true);
						return;
					}
					setPendingDrop({ ...info, resolve });
				}),
			[confirmDragAndDrop, overwritingRef, setPendingDrop],
		),
		onReorderRoots,
		onExternalImportSettled,
		onRootReorderSettled,
		reorderableRootKeys,
		resolveAbsPath,
		// info 只读 glob 目标目录拒绝投放（按行所属根判定）
		isReadonlyRel: useCallback(
			(rootKeyOfRow: string, rel: string, isDir: boolean) => isReadonlyByGlob(rel, isDir),
			[isReadonlyByGlob],
		),
		// info 外部拖入同名冲突预判（确保目录已加载后读取模型子项名）
		existingNamesOf: useCallback(
			async (rootKeyOfRow: string, destRel: string) => {
				await ensureDirLoaded(rootKeyOfRow, destRel);
				return childNamesOf(rootKeyOfRow, destRel);
			},
			[ensureDirLoaded, childNamesOf],
		),
		// 同名覆盖确认（逐个列出冲突项）
		confirmOverwrite: useCallback(
			(info: { names: string[]; destLabel: string }) =>
				new Promise<boolean>((resolve) => setPendingOverwrite({ ...info, resolve })),
			[setPendingOverwrite],
		),
		// 根重排专用确认
		beforeReorderRoots: useCallback(
			(info: { sourceRootKey: string; targetRootKey: string; position: 'before' | 'after' }) =>
				new Promise<boolean>((resolve) => setPendingReorder({ ...info, resolve })),
			[setPendingReorder],
		),
		autoOpenDroppedFile,
		onOpenFile: useCallback(
			(rel: string, rootKeyOfRow: string, opts?: { pinned?: boolean; preserveFocus?: boolean }) =>
				onOpenFile(rel, rootKeyOfRow, opts),
			[onOpenFile],
		),
		scrollContainer: useCallback(() => containerRef.current, [containerRef]),
		// info 拖拽移动/复制失败提示（与 Ctrl+V 链路一致）
		notifyError,
		t,
	});

	/** 行/容器 dragover：跨窗口在途载荷不可读时仅放行默认投放，实际载荷校验留到 drop */
	const handleRowDragOver = useCallback(
		(e: React.DragEvent<Element>, row: ExplorerRow | null) => {
			if (!getExplorerDragPayload() && isInternalExplorerDrag(Array.from(e.dataTransfer.types))) {
				e.preventDefault();
			}
			dnd.onRowDragOver(e, row);
		},
		[dnd],
	);

	/** 行/容器 drop：先按 dataTransfer 补全跨窗口载荷，再复用同窗口投放编排 */
	const handleRowDrop = useCallback(
		(e: React.DragEvent<Element>, row: ExplorerRow | null) => {
			ensureDropPayload(e);
			dnd.onRowDrop(e, row);
		},
		[dnd, ensureDropPayload],
	);

	return { dnd, handleRowDragOver, handleRowDrop };
}
