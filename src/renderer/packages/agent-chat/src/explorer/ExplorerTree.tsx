/**
 * ExplorerTree — 资源管理器树（树交互遵循编辑器资源管理器规格）：
 * useExplorerModel 数据 + useVirtualizer 虚拟滚动（行高 22/overscan 10）+ 行为纯函数接线。
 * 本文件只保留编排与 JSX 接线：行交互/键盘/剪贴板/装饰/弹窗均下沉到独立模块。
 */

import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import styled from 'styled-components';
import { useI18n } from '../i18n';
import { MAIN_ROOT_KEY } from '../utils/workspaceFolders';
import { useExplorerTreeModel } from './hooks/useExplorerTreeModel';
import { ExplorerContextMenu, type ExplorerMenuState } from './ExplorerContextMenu';
import { ExplorerIconFonts } from './fileIcons';
import { ExplorerScrollbar } from './ExplorerScrollbar';
import { ExplorerFilterInput } from './components/ExplorerFilterInput';
import { ExplorerStickyHeaderView } from './components/ExplorerStickyHeader';
import { ExplorerRowsView } from './components/ExplorerRowsView';
import { ExplorerEmptyView } from './components/ExplorerEmptyView';
import { ExplorerDeleteConfirmDialog } from './components/ExplorerDeleteConfirmDialog';
import { ExplorerDropConfirmDialog, ExplorerReorderDialog } from './components/ExplorerDropDialogs';
import { ExplorerClipboardImportDialog, ExplorerOverwriteDialog } from './components/ExplorerImportDialogs';
import { ExplorerTrashFallbackDialog, ExplorerUndoConfirmDialog } from './components/ExplorerRecoveryDialogs';
import { resolveStickyHeader } from './explorerStickyHeader';
import { useExplorerPendingDirs } from './hooks/useExplorerPendingDirs';
import { useExplorerSegmentNav } from './hooks/useExplorerSegmentNav';
import { useExplorerRowInteractions } from './hooks/useExplorerRowInteractions';
import { useExplorerGitDecorations } from './hooks/useExplorerGitDecorations';
import { useExplorerClipboard } from './hooks/useExplorerClipboard';
import { useExplorerKeyHandler } from './hooks/useExplorerKeyHandler';
import { useExplorerFilterBar } from './hooks/useExplorerFilterBar';
import { useExplorerConfirmFlows } from './hooks/useExplorerConfirmFlows';
import { useExplorerDropIntegration } from './hooks/useExplorerDropIntegration';
import { useExplorerMenuRunner } from './hooks/useExplorerMenuRunner';
import { useExplorerTrashFallback } from './hooks/useExplorerTrashFallback';
import { filterTreeRows } from './explorerFilterCore';
import { useExplorerSortPrefs } from './explorerSortPrefs';
import { normalizeExplorerViewSettings } from './explorerSettings';
import { useCompareSelection } from './compareSelection';
import { clearExplorerUndoJournal } from './explorerUndoJournal';
import { useExplorerUndoKeys } from './useExplorerUndoKeys';
import { useExplorerTreeReadonlyGate } from './hooks/useExplorerTreeReadonlyGate';
import './styles/vscodeExplorer.css';
import { useExplorerDeleteFlow } from './hooks/useExplorerDeleteFlow';
import type { ExplorerRow } from './flattenRows';
import type { ExplorerTreeProps, WorkspaceExplorerHandle } from './types';

/** 行高（VS Code explorer 固定 22px） */
const ROW_HEIGHT = 22;
/** 虚拟滚动 overscan */
const OVERSCAN = 10;

/** 过滤输入 + 结果计数行（树区顶部，VS Code explorer filter 观感） */
const FilterBar = styled.div`
	display: flex;
	flex-direction: column;
	gap: 2px;
	padding: 4px 8px;
`;

/** 过滤截断提示行 */
const FilterTruncatedHint = styled.div`
	font-size: 11px;
	color: var(--void-fg-2);
	user-select: none;
`;

/** 树滚动容器 */
const TreeScroll = styled.div`
	position: relative;
	height: 100%;
	overflow-y: auto;
	overflow-x: hidden;
	outline: none;
`;

/** 树外框（overlay 滚动条的定位宿主；原生滚动条隐藏） */
const TreeHost = styled.div`
	position: relative;
	height: 100%;
	width: 100%;
	overflow: hidden;
`;

/** 树组件（forwardRef 暴露 beginCreate/collapseAll 兼容旧 WorkspaceExplorerHandle 契约） */
export const ExplorerTree = forwardRef<WorkspaceExplorerHandle, ExplorerTreeProps>(function ExplorerTree(props, ref) {
	const { shell, roots, pathStatus, pathStatusByRoot, selectedRel, selectedRootKey, fsEpoch, dirRefresh, onDirRefreshConsumed, onOpenFile, explorerActions, actionsByRoot, onRemoveRoot, clipboard, setClipboard, onCancelCut, rootKey, folderMissing, onFindInFolder, settings, revealFocusNoScroll, visibleRelsByRoot, onReorderRoots, reorderableRootKeys, resolveAbsPath, persistKey, readOnlyRootKeys, referenceRootsEditable, notifyError, isReadonlyRow, isReadonlyRel, isRowDirty, onDontAskDelete, focusEditor } = props;
	const { t } = useI18n();
	/** 资源管理器视图设置（未注入时用默认值） */
	const viewSettings = useMemo(() => normalizeExplorerViewSettings(settings), [settings]);
	/** 只读门禁（只读根集合 + 只读 glob + 导入目标判定） */
	const { isReadonlyByGlob, readOnlyRootSet, isImportTargetReadonly } = useExplorerTreeReadonlyGate({
		viewSettings,
		roots,
		readOnlyRootKeys,
		referenceRootsEditable,
		isReadonlyRel,
	});
	/** 树刷新器镜像（模型 hook 内部的提交回调读取，避免初始化前引用） */
	const refreshRef = useRef<() => void>(() => {});
	/** 空白区/键盘操作的缺省根键（焦点根；多根树仅用于无行上下文的操作） */
	const treeRootKey = rootKey ?? roots[0]?.rootKey ?? MAIN_ROOT_KEY;
	/** 按根解析动作集（多根合并树：参考根/主根各自动作桥；单根树回退 explorerActions） */
	const actionsOf = useCallback(
		(rootKeyOfRow: string | undefined) => (rootKeyOfRow ? actionsByRoot?.[rootKeyOfRow] ?? explorerActions ?? null : explorerActions ?? null),
		[actionsByRoot, explorerActions]
	);
	/** 按根解析 git 状态映射（多根合并树：各根独立状态；单根树回退 pathStatus） */
	const statusOfRoot = useCallback(
		(rootKeyOfRow: string | undefined) => (rootKeyOfRow ? pathStatusByRoot?.[rootKeyOfRow] ?? pathStatus : pathStatus),
		[pathStatusByRoot, pathStatus]
	);
	/** 根键 → 显示名（根重排确认文案展示源/目标文件夹名） */
	const rootLabelOf = useCallback(
		(rootKeyOfTarget: string) => roots.find((r) => r.rootKey === rootKeyOfTarget)?.label ?? rootKeyOfTarget,
		[roots],
	);
	/** 滚动容器（虚拟列表滚动元素 + 键盘焦点） */
	const containerRef = useRef<HTMLDivElement>(null);
	/** 树是否持有键盘焦点（决定激活/失焦选中色） */
	const [treeFocused, setTreeFocused] = useState(false);
	/** 右键菜单状态（row=null 表示树空白区） */
	const [menu, setMenu] = useState<ExplorerMenuState | null>(null);
	/** 比较基线快照（域级暂存镜像；菜单派发读最新值，不进渲染路径） */
	const compareSelectionRef = useRef<{ rootKey: string; relPath: string; displayName: string } | null>(null);
	/** 过滤查找输入状态（draft/query 防抖 + Ctrl+F 与 Esc 接线） */
	const { filterDraft, filterQuery, filterOpen, filterInputRef, handleFilterChange, handleFilterEscape, openFilter } = useExplorerFilterBar({
		containerRef,
		folderMissing,
	});

	// 排序偏好（模块级外部 store + localStore 持久化；多实例共享）
	const { sortOrder } = useExplorerSortPrefs();
	// 比较基线（模块级外部 store；快照同步到 ref 供事件回调读取，不进渲染路径）
	const compareSelection = useCompareSelection();
	compareSelectionRef.current = compareSelection;

	// 数据编排（懒加载/fsEpoch 重拉/reveal 定位/内联编辑状态机；排序接持久化偏好）
	const model = useExplorerTreeModel({
		shell,
		roots,
		fsEpoch,
		dirRefresh,
		onDirRefreshConsumed,
		sortOrder,
		viewSettings,
		visibleRelsByRoot,
		persistKey,
		// info 定位根键取激活 tab 归属根（多根树定位到对应子树），缺省回落树焦点根（单根树/旧调用零改动）
		revealTarget: useMemo(() => (selectedRel ? { rootKey: selectedRootKey ?? treeRootKey, rel: selectedRel } : null), [selectedRel, selectedRootKey, treeRootKey]),
		// info 过滤生效时平铺（不套用文件嵌套），与过滤模式一致
		bypassNesting: viewSettings.findMode === 'filter' && filterQuery.trim() !== '',
		actionsOf,
		isReadonlyByGlob,
		notifyError,
		t,
		refreshRef,
		onOpenFile,
		// info 失联降级信息交给模型统一计算失联根集合
		folderMissing,
		rootKey: treeRootKey,
	});
	const { rows, expanded, toggleDir, collapseAll, selection, setSelection, inlineEdit, ensureDirLoaded, refresh, expandDir, toggleExpandedKey, truncatedTotal, rootErrorKeys, missingRootKeys, childNamesOf } = model;
	refreshRef.current = refresh;

	// 工作区切换清空撤销日志（旧工作区路径不再适用）
	useEffect(() => {
		clearExplorerUndoJournal();
	}, [persistKey]);

	// 撤销/重做键盘执行器（成功后重拉已加载目录；提示由日志条目闭包发出；按设置启用与确认）
	const { runUndo, runRedo, pendingConfirm: undoConfirm, confirmPending: confirmUndoPending, cancelPending: cancelUndoPending } = useExplorerUndoKeys({
		refresh,
		enabled: viewSettings.enableUndo,
		confirmUndo: viewSettings.confirmUndo,
	});

	/** 过滤派生：按设置的模式与匹配类型产出可见行 + 命中区间 + 目录角标（空查询 rows 原引用直通） */
	const filtered = useMemo(
		() => filterTreeRows(rows, filterQuery, { mode: viewSettings.findMode, matchType: viewSettings.findMatchType }),
		[rows, filterQuery, viewSettings.findMode, viewSettings.findMatchType],
	);
	/** 实际渲染行（过滤后） */
	const visibleRows = filtered.rows;
	/** 行 key → 命中区间（行渲染高亮） */
	const highlightByKey = filtered.highlightByKey;
	/** 行 key → 目录后代命中数（目录角标） */
	const countByKey = filtered.countByKey;
	/** 未加载目录展开请求中的行 key（行内 loading 兜底） */
	const pendingDirs = useExplorerPendingDirs(visibleRows);
	/** 加载中标记与查询（稳定引用，供回调依赖） */
	const { markPending: markPendingDir, isPending: isPendingDir } = pendingDirs;
	/** 压缩链分段焦点（←/→ 段间移动；Esc 清除） */
	const segmentNav = useExplorerSegmentNav({ focusKey: selection.focusKey, rows: visibleRows });

	/** 焦点根键（键盘焦点行所属根；无焦点回退首个根。空白区/键盘操作的上下文根） */
	const focusRootKey = useMemo(() => {
		if (selection.focusKey) {
			const hit = visibleRows.find((r) => r.key === selection.focusKey);
			if (hit) {
				return hit.node.rootKey;
			}
		}
		return treeRootKey;
	}, [selection.focusKey, visibleRows, treeRootKey]);

	/** 自动定位目标行键（focusNoScroll 时仅该行不滚动） */
	const revealRowKey = useMemo(() => {
		if (!selectedRel) {
			return null;
		}
		const root = selectedRootKey ?? treeRootKey;
		return (
			visibleRows.find(
				(r) => r.node.rootKey === root && (r.node.rel === selectedRel || r.trail.some((n) => n.rel === selectedRel)),
			)?.key ?? null
		);
	}, [selectedRel, selectedRootKey, treeRootKey, visibleRows]);

	/** 确认类流程编排（同名覆盖 / 根重排 / 拖放确认） */
	const confirmFlows = useExplorerConfirmFlows({ refresh, onReorderRoots });
	const {
		pendingOverwrite,
		setPendingOverwrite,
		overwriting,
		overwritingRef,
		pendingReorder,
		setPendingReorder,
		reordering,
		pendingDrop,
		setPendingDrop,
		handleConfirmOverwrite,
		handleCancelOverwrite,
		handleConfirmReorder,
		handleCancelReorder,
		handleConfirmPendingDrop,
		handleCancelPendingDrop,
		refreshForDrop,
		reorderRootsForDrop,
		settleExternalImport,
		settleRootReorder,
	} = confirmFlows;

	/** 拖放接线（跨窗口载荷补全 + 拖拽编排 + 容器级事件） */
	const { dnd, handleRowDragOver, handleRowDrop } = useExplorerDropIntegration({
		rows: visibleRows,
		selection,
		actionsOf,
		focusRootKey,
		shell,
		expanded,
		ensureDirLoaded,
		toggleDir,
		refreshForDrop,
		enabled: viewSettings.enableDragAndDrop,
		confirmDragAndDrop: viewSettings.confirmDragAndDrop,
		setPendingDrop,
		overwritingRef,
		setPendingOverwrite,
		setPendingReorder,
		onReorderRoots: reorderRootsForDrop,
		onExternalImportSettled: settleExternalImport,
		onRootReorderSettled: settleRootReorder,
		reorderableRootKeys,
		resolveAbsPath,
		isReadonlyByGlob,
		childNamesOf,
		autoOpenDroppedFile: viewSettings.autoOpenDroppedFile,
		onOpenFile,
		containerRef,
		notifyError,
		t,
	});

	/** 行 key → 索引映射（事件委托定位） */
	const keyIndex = useMemo(() => {
		const m = new Map<string, number>();
		visibleRows.forEach((r, i) => m.set(r.key, i));
		return m;
	}, [visibleRows]);

	/** 行标签快照（删除执行期取实时行序） */
	const rowsRef = useRef(visibleRows);
	rowsRef.current = visibleRows;

	/** 行级只读判定：只读根集合 ∪ 只读 glob 规则 ∪ 上层补充回调 */
	const isRowReadonly = useCallback(
		(row: ExplorerRow) =>
			readOnlyRootSet.has(row.node.rootKey) ||
			isReadonlyByGlob(row.node.rel, row.node.kind === 'dir') ||
			(isReadonlyRow?.(row) ?? false),
		[readOnlyRootSet, isReadonlyByGlob, isReadonlyRow],
	);
	/** 最新可见行读取器（删除执行期取实时行序） */
	const getRows = useCallback(() => rowsRef.current, []);
	/** 删除流程（根行保护 + 前置警告 + 确认弹窗 + 执行 loading + 焦点回退） */
	const deleteFlow = useExplorerDeleteFlow({
		getRows,
		selection,
		actionsOf,
		confirmDelete: viewSettings.confirmDelete,
		filesEnableTrash: viewSettings.filesEnableTrash,
		isReadonlyRow: isRowReadonly,
		isRowDirty,
		onDontAskDelete,
		setSelection,
		// info 删除链路错误提示与文案
		notifyError,
		t,
	});
	const {
		pending: deletePending,
		executing: deleteExecuting,
		requestDelete,
		setDontAsk: setDeleteDontAsk,
		continueFromWarning: continueDelete,
		cancel: cancelDelete,
		confirm: confirmDelete,
		trashFallback,
		retryPermanent: retryDeletePermanent,
		dismissTrashFallback: dismissDeleteTrashFallback,
	} = deleteFlow;

	/** 回收站降级确认执行态（弹窗保持到执行结束） */
	const { trashRetrying, handleRetryPermanent, handleDismissTrashFallback } = useExplorerTrashFallback({
		deleteExecuting,
		trashFallback,
		retryPermanent: retryDeletePermanent,
		dismissTrashFallback: dismissDeleteTrashFallback,
	});

	/** 新建输入行（new-file/new-dir）——VS Code 语义：作为目标目录的最后一个子项内联展示 */
	const inlineNew = inlineEdit.edit && (inlineEdit.edit.kind === 'new-file' || inlineEdit.edit.kind === 'new-dir') ? inlineEdit.edit : null;
	/** 新建输入行插入位（扁平索引）与行深度：限定目标根，定位到目标目录自身及其可见后代之后 */
	const inlineNewSpot = useMemo(() => {
		if (!inlineNew) {
			return null;
		}
		const parentRel = inlineNew.parentRel;
		const targetRootKey = inlineNew.rootKey;
		/** 目标目录行深度（-1 = 未在可见行中） */
		let parentDepth = -1;
		/** 插入索引 */
		let index = 0;
		for (let i = 0; i < visibleRows.length; i++) {
			const rel = visibleRows[i].node.rel;
			if (visibleRows[i].node.rootKey !== targetRootKey) {
				continue;
			}
			const isParent = rel === parentRel;
			const isDesc = parentRel === '' ? rel !== '' : rel.startsWith(`${parentRel}/`);
			if (isParent) {
				parentDepth = visibleRows[i].depth;
			}
			if (isParent || isDesc) {
				index = i + 1;
			}
		}
		return { index, depth: parentDepth >= 0 ? parentDepth + 1 : 1 };
	}, [inlineNew, visibleRows]);

	// 新建时展开并加载目标目录（VS Code：setEditable 自动 reveal 目标目录后内联输入）
	useEffect(() => {
		const e = inlineEdit.edit;
		if (!e || e.kind === 'rename') {
			return;
		}
		expandDir(e.rootKey, e.parentRel);
	}, [inlineEdit.edit, expandDir]);

	// 虚拟滚动（行高 22、overscan 10；新建输入行计入总数）
	const virtualizer = useVirtualizer({
		count: visibleRows.length + (inlineNewSpot ? 1 : 0),
		getScrollElement: () => containerRef.current,
		estimateSize: () => ROW_HEIGHT,
		overscan: OVERSCAN,
	});
	/** 虚拟行（粘性表头与行渲染共用一次读取） */
	const virtualItems = virtualizer.getVirtualItems();
	/** 滚动偏移（虚拟器权威值；测试桩缺省时回落首个虚拟行起点） */
	const scrollTop = virtualizer.scrollOffset ?? virtualItems[0]?.start ?? 0;
	/** 视口顶部粘性祖先行（首个可见行的折叠层级） */
	const stickyHeader = useMemo(
		() => resolveStickyHeader({ rows: visibleRows, scrollOffset: scrollTop, rowHeight: ROW_HEIGHT }),
		[visibleRows, scrollTop],
	);

	// 焦点/选中变化滚动进视口（虚拟列表未滚动区域不可见）
	useEffect(() => {
		if (!selection.focusKey) {
			return;
		}
		// focusNoScroll：仅自动定位目标行不滚动，键盘导航仍滚动
		if (revealFocusNoScroll && revealRowKey && selection.focusKey === revealRowKey) {
			return;
		}
		const idx = keyIndex.get(selection.focusKey);
		if (idx !== undefined) {
			virtualizer.scrollToIndex(idx, { align: 'auto' });
		}
	}, [selection.focusKey, keyIndex, virtualizer, revealFocusNoScroll, revealRowKey]);

	/** 行交互编排（选择迁移、展开语义、双击/中键/右键；容器事件由本组件挂载） */
	const interactions = useExplorerRowInteractions({
		visibleRows,
		selection,
		setSelection,
		keyIndex,
		expanded,
		toggleDir,
		toggleExpandedKey,
		markPendingDir,
		actionsOf,
		onOpenFile,
		inlineEditing: Boolean(inlineEdit.edit),
		beginInlineEdit: inlineEdit.begin,
		focusRootKey,
		expandMode: viewSettings.expandMode,
		openMode: viewSettings.openMode,
		fileNestingExpand: viewSettings.fileNestingExpand,
		containerRef,
		setMenu,
	});
	const { focusIndex, isRowExpanded, toggleRowExpanded, focusParentOf, onRowClick, onRowDoubleClick, onRowAuxClick, onRowContextMenu } = interactions;

	/** 剪贴板编排（copy/cut/paste + 系统剪贴板导入确认） */
	const clipboardController = useExplorerClipboard({
		actionsOf,
		focusRootKey,
		clipboard,
		setClipboard,
		selectedKeys: selection.selected,
		keyIndex,
		visibleRows,
		onOpenFile,
		setSelection,
		refresh,
		notifyError,
		t,
		isReadonlyByGlob,
		isImportTargetReadonly,
		confirmPasteNative: viewSettings.confirmPasteNative,
		resolveAbsPath,
		onCancelCut,
	});
	const { handleClipboard, handleCancelCut, pendingImport, importing, setPendingImport, handleConfirmImportClipboard } = clipboardController;

	/** 右键菜单动作编排（落点解析、比较基线与动作派发） */
	const { menuRunner, closeMenu, handleAddToChat, handleSelectForCompare, handleCompareWith } = useExplorerMenuRunner({
		menu,
		setMenu,
		focusRootKey,
		actionsOf,
		inlineEdit,
		handleClipboard,
		requestDelete,
		onOpenFile,
		isRowReadonly,
		onFindInFolder,
		compareSelectionRef,
	});

	/** 行重命名内联编辑开启（键盘 F2 入口） */
	const beginRename = useCallback(
		(row: ExplorerRow) => {
			inlineEdit.begin({ kind: 'rename', rel: row.node.rel, isDir: row.node.kind === 'dir', initial: row.node.name, rootKey: row.node.rootKey });
		},
		[inlineEdit],
	);

	/** 键盘语义分派（B4.1-B4.9 + type-ahead） */
	const { onKeyDown } = useExplorerKeyHandler({
		inlineEditing: Boolean(inlineEdit.edit),
		cancelInlineEdit: inlineEdit.cancel,
		selection,
		setSelection,
		keyIndex,
		visibleRows,
		isRowExpanded,
		toggleRowExpanded,
		onOpenFile,
		focusEditor,
		focusIndex,
		focusParentOf,
		beginRename,
		handleClipboard,
		requestDelete,
		openFilter,
		clipboard,
		handleCancelCut,
		filterOpen,
		filterDraft,
		handleFilterEscape,
		runUndo,
		runRedo,
		segmentNav,
		filesEnableTrash: viewSettings.filesEnableTrash,
		isRowReadonly,
		containerRef,
		rowHeight: ROW_HEIGHT,
	});

	// 对外命令：标题栏 inline 新建 / 折叠全部 / 手动刷新（兼容旧 WorkspaceExplorerHandle）
	useImperativeHandle(
		ref,
		() => ({
			beginCreate: (kind) => {
				// VS Code：以当前选中项为基准（目录=自身；文件=其父目录；无选中=焦点根仓根）
				const focusRow = selection.focusKey ? visibleRows.find((r) => r.key === selection.focusKey) ?? null : null;
				const parentRel = focusRow ? (focusRow.node.kind === 'dir' ? focusRow.node.rel : focusRow.node.parent?.rel ?? '') : '';
				const targetRootKey = focusRow?.node.rootKey ?? focusRootKey;
				inlineEdit.begin({ kind: kind === 'dir' ? 'new-dir' : 'new-file', parentRel, rootKey: targetRootKey });
			},
			collapseAll: () => collapseAll(),
			refresh: () => refresh(),
		}),
		[inlineEdit, collapseAll, refresh, selection.focusKey, visibleRows, focusRootKey],
	);

	/** 行 git 装饰（状态字母、徽标、目录聚合气泡） */
	const gitDecorations = useExplorerGitDecorations({
		roots,
		statusOfRoot,
		visibleRows,
		excludeGitIgnore: viewSettings.excludeGitIgnore,
		t,
	});
	const { gitLabelOf, gitStatusName, showBubbleOf, bubbleTitleOf } = gitDecorations;

	/** 焦点行祖先链层数（引导线 active 覆盖；VS Code activeIndentNodes 语义） */
	const activeDepthOf = useCallback((row: ExplorerRow) => (treeFocused && selection.focusKey === row.key ? row.depth : 0), [treeFocused, selection.focusKey]);

	// 失联 folder：灰态提示且不渲染树内容
	if (folderMissing) {
		return (
			<TreeHost>
				<TreeScroll ref={containerRef} className="yuna-explorer" role="tree" aria-label={t('explorer.treeLabel')} data-testid="explorer-tree" data-explorer-tree>
					<ExplorerEmptyView text={t('app.folderMissingHint')} missing />
				</TreeScroll>
				<ExplorerScrollbar scrollRef={containerRef} />
			</TreeHost>
		);
	}

	return (
		<TreeHost>
			{filterOpen ? (
				<FilterBar>
					<ExplorerFilterInput ref={filterInputRef} value={filterDraft} onChange={handleFilterChange} onEscape={handleFilterEscape} />
					{filtered.truncated ? <FilterTruncatedHint role="status">{t('explorer.filterTruncated')}</FilterTruncatedHint> : null}
				</FilterBar>
			) : null}
			<TreeScroll
			ref={containerRef}
			className={`yuna-explorer${inlineEdit.edit ? ' yuna-explorer-editing' : ''}${
				viewSettings.renderIndentGuides === 'always' ? ' always' : ''
			}`}
			role="tree"
			aria-label={t('explorer.treeLabel')}
			tabIndex={0}
			data-testid="explorer-tree"
			data-explorer-tree
			onFocus={() => setTreeFocused(true)}
			// 鼠标点击（含行内）后焦点收拢到树容器：点击行后 F2/Delete/Enter 等键盘语义立即可用
			// info 行是 draggable：mousedown 阶段浏览器为拖拽初始化把焦点重置回 body，
			// info 故在 click（拖拽未启动）与宏任务两个时机兜底收拢
			onMouseDown={() => {
				window.setTimeout(() => {
					if (!inlineEdit.edit && document.activeElement !== containerRef.current && !document.querySelector('.monaco-inputbox input')) {
						containerRef.current?.focus();
					}
				}, 0);
			}}
			onBlur={(e) => {
				// 焦点仍在容器内（如 inline 输入框）不算失焦
				if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
					setTreeFocused(false);
				}
			}}
			onKeyDown={onKeyDown}
			onClick={onRowClick}
			onDoubleClick={onRowDoubleClick}
			onAuxClick={onRowAuxClick}
			onContextMenu={onRowContextMenu}
			// 容器级拖放（行内事件已阻止冒泡，此处仅承接空白区=仓根投放）
			onDragOver={(e) => handleRowDragOver(e, null)}
			onDragLeave={(e) => dnd.onRowDragLeave(e, null)}
			onDrop={(e) => handleRowDrop(e, null)}
			onDragEnd={dnd.onDragEnd}
		>
			{/* Seti/codicon 图标字体（@font-face 全局注入一次） */}
			<ExplorerIconFonts />
			{/* 粘性目录表头（滚动时固定首个可见行的最近祖先） */}
			{stickyHeader ? (
				<ExplorerStickyHeaderView
					header={stickyHeader}
					title={t('explorer.stickyJump')}
					onActivate={() => {
						focusIndex(stickyHeader.index);
						virtualizer.scrollToIndex(stickyHeader.index, { align: 'start' });
					}}
				/>
			) : null}
			{/* 空态区分：过滤无命中给专用文案，「无文件」仅留给真实空目录 */}
			{visibleRows.length === 0 && filterQuery.trim() ? (
				<ExplorerEmptyView text={t('explorer.filterNoResults')} missing={false} />
			) : visibleRows.length === 0 && !inlineEdit.edit ? (
				<ExplorerEmptyView text={t('explorer.empty')} missing={false} />
			) : null}
			<ExplorerRowsView
				virtualItems={virtualItems}
				totalSize={virtualizer.getTotalSize()}
				rows={visibleRows}
				inlineSpot={inlineNewSpot}
				inlineEdit={inlineEdit}
				selection={selection}
				isRowExpanded={isRowExpanded}
				indentStep={viewSettings.treeIndent}
				indentGuides={viewSettings.renderIndentGuides}
				git={{
					labelOf: gitLabelOf,
					statusName: gitStatusName,
					bubbleTitleOf,
					showBubbleOf,
					colorsEnabled: viewSettings.gitDecorationsColors,
					badgesEnabled: viewSettings.gitDecorationsBadges,
				}}
				clipboard={clipboard}
				missingRootKeys={missingRootKeys}
				rootErrorKeys={rootErrorKeys}
				activeDepthOf={activeDepthOf}
				drag={{
					targetKey: dnd.dropTargetKey,
					indicator: dnd.dropIndicator,
					onDragStart: dnd.onRowDragStart,
					onDragOver: (e, row) => handleRowDragOver(e, row),
					onDragLeave: dnd.onRowDragLeave,
					onDrop: (e, row) => handleRowDrop(e, row),
					onDragEnd: dnd.onDragEnd,
				}}
				highlightByKey={highlightByKey}
				countByKey={countByKey}
				isRowReadonly={isRowReadonly}
				isPendingDir={isPendingDir}
				activeSegmentIndexFor={segmentNav.activeIndexFor}
				truncatedTotal={truncatedTotal}
				dragEnabled={viewSettings.enableDragAndDrop}
				hasActionsOf={(rootKeyOfRow) => Boolean(actionsOf(rootKeyOfRow))}
				t={t}
			/>
			{/* 右键菜单（fixed 定位 + 视口钳制；动作经 runner 闭包接线到树动作面） */}
			{menu && menuRunner ? (
				<ExplorerContextMenu
					menu={menu}
					runner={menuRunner}
					clipboard={clipboard}
					treeRootKey={menu.row?.node.rootKey ?? focusRootKey}
					onAddToChat={(rel, isDir, newChat, label) => handleAddToChat(rel, isDir, newChat, menu.row?.node.rootKey ?? focusRootKey, label)}
					onSelectForCompare={handleSelectForCompare}
					onCompareWith={handleCompareWith}
					onRemoveRoot={onRemoveRoot}
					onClose={closeMenu}
				/>
			) : null}
			{/* 删除确认（explorer.confirmDelete；挂载到窗口根容器；含警告与「不再询问」） */}
			<ExplorerDeleteConfirmDialog
				pending={deletePending}
				executing={deleteExecuting}
				showDontAsk={Boolean(onDontAskDelete)}
				onDontAskChange={setDeleteDontAsk}
				onContinue={continueDelete}
				onCancel={cancelDelete}
				onConfirm={confirmDelete}
			/>
			{/* 回收站删除失败降级确认（执行期确认按钮 loading + 禁用取消） */}
			<ExplorerTrashFallbackDialog
				open={trashFallback !== null || trashRetrying}
				loading={trashRetrying || deleteExecuting}
				onConfirm={handleRetryPermanent}
				onCancel={handleDismissTrashFallback}
			/>
			{/* 撤销确认（explorer.confirmUndo） */}
			<ExplorerUndoConfirmDialog pending={undoConfirm} onConfirm={confirmUndoPending} onCancel={cancelUndoPending} />
			{/* 同名覆盖导入确认（外部拖入冲突清单；执行期确认按钮 loading + 禁用取消） */}
			<ExplorerOverwriteDialog pending={pendingOverwrite} overwriting={overwriting} onConfirm={handleConfirmOverwrite} onCancel={handleCancelOverwrite} />
			{/* 根目录重排确认（root→root 拖拽专用；展示源/目标文件夹名与执行期 loading） */}
			<ExplorerReorderDialog pending={pendingReorder} reordering={reordering} rootLabelOf={rootLabelOf} onConfirm={handleConfirmReorder} onCancel={handleCancelReorder} />
			{/* 拖放确认（explorer.confirmDragAndDrop） */}
			<ExplorerDropConfirmDialog pending={pendingDrop} onConfirm={handleConfirmPendingDrop} onCancel={handleCancelPendingDrop} />
			{/* 系统剪贴板文件导入确认（内部剪贴板为空时 Ctrl+V 触发） */}
			<ExplorerClipboardImportDialog
				pending={pendingImport}
				importing={importing}
				onConfirm={() => void handleConfirmImportClipboard()}
				onCancel={() => setPendingImport(null)}
			/>
			</TreeScroll>
			<ExplorerScrollbar scrollRef={containerRef} />
		</TreeHost>
	);
});
