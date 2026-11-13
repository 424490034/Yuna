/**
 * ExplorerTree — 资源管理器树（树交互遵循编辑器资源管理器规格）：
 * useExplorerModel 数据 + useVirtualizer 虚拟滚动（行高 22/overscan 10）+ 行为纯函数接线。
 */

import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import styled from 'styled-components';
import { useI18n } from '../i18n';
import { MAIN_ROOT_KEY } from '../utils/workspaceFolders';
import { applyRowClick, createTypeAhead, dispatchKey } from './behaviorTable';
import { aggregateDirStatus, dirStatusOf, dirStatusTitleOf } from './gitDecorate';
import { useExplorerModel } from './useExplorerModel';
import { useExplorerDragDrop } from './useExplorerDragDrop';
import { useClipboardFilePaths } from './useClipboardFilePaths';
import { ExplorerContextMenu, type ExplorerMenuRunner, type ExplorerMenuState } from './ExplorerContextMenu';
import { ExplorerRowView } from './components/ExplorerRow';
import { ExplorerIconFonts } from './fileIcons';
import { ExplorerScrollbar } from './ExplorerScrollbar';
import { ExplorerFilterInput } from './components/ExplorerFilterInput';
import { ExplorerStickyHeaderView } from './components/ExplorerStickyHeader';
import { resolveStickyHeader } from './explorerStickyHeader';
import { useExplorerPendingDirs } from './hooks/useExplorerPendingDirs';
import { useExplorerSegmentNav } from './hooks/useExplorerSegmentNav';
import {
  filterTreeRows,
  type ExplorerFilterRange,
} from './explorerFilterCore';
import { useExplorerSortPrefs } from './explorerSortPrefs';
import { normalizeExplorerViewSettings } from './explorerSettings';
import { clearCompareSelection, setCompareSelection, useCompareSelection } from './compareSelection';
import { nestCollapsedKey } from './flattenRows';
import { clearExplorerUndoJournal } from './explorerUndoJournal';
import { useExplorerUndoKeys } from './useExplorerUndoKeys';
import { EditorThemeModal } from '../components/common/editorThemeModal.styles';
import './styles/vscodeExplorer.css';
import { ExplorerInlineInput } from './components/ExplorerInlineInput';
import { ExplorerEmptyView } from './components/ExplorerEmptyView';
import { summarizeClipboardImport } from './clipboardImportSummary';
import type { ExplorerRow } from './flattenRows';
import type { ExplorerTreeProps, WorkspaceExplorerHandle } from './types';

/** 行高（VS Code explorer 固定 22px） */
const ROW_HEIGHT = 22;
/** 虚拟滚动 overscan */
const OVERSCAN = 10;
/** 空目录聚合状态（查表未命中该根时的兜底，避免逐次分配） */
const EMPTY_AGGREGATED: Map<string, string> = new Map();
/** 过滤输入防抖时长 */
const FILTER_DEBOUNCE_MS = 200;
/** git 状态字母 → i18n 状态名键后缀（U/M/A/D/C/I → explorer.gitDecoration.*） */
const GIT_STATUS_I18N_KEYS: Record<string, string> = {
	U: 'explorer.gitDecoration.untracked',
	M: 'explorer.gitDecoration.modified',
	A: 'explorer.gitDecoration.added',
	D: 'explorer.gitDecoration.deleted',
	C: 'explorer.gitDecoration.conflict',
	I: 'explorer.gitDecoration.ignored',
};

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

/** 系统剪贴板导入目标目录说明 */
const ImportDestLine = styled.p`
	margin: 0 0 6px;
	color: var(--void-fg-3);
	font-size: var(--void-font-size-sm, 12px);
`;

/** 系统剪贴板导入文件名清单（限高滚动） */
const ImportNameList = styled.ul`
	max-height: 180px;
	margin: 4px 0 0;
	padding-left: 18px;
	overflow-y: auto;
	color: var(--void-fg-2);
	font-size: var(--void-font-size-sm, 12px);
`;

/** 系统剪贴板导入文件名条目（单行省略） */
const ImportNameItem = styled.li`
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
`;

/** 系统剪贴板导入溢出提示 */
const ImportOverflowLine = styled.p`
	margin: 4px 0 0;
	color: var(--void-fg-3);
	font-size: var(--void-font-size-sm, 12px);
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
	const { shell, roots, pathStatus, pathStatusByRoot, selectedRel, selectedRootKey, fsEpoch, onOpenFile, explorerActions, actionsByRoot, onRemoveRoot, clipboard, setClipboard, onCancelCut, rootKey, folderMissing, onFindInFolder, settings, revealFocusNoScroll, visibleRelsByRoot, onReorderRoots, reorderableRootKeys, resolveAbsPath, persistKey, readOnlyRootKeys, referenceRootsEditable, notifyError } = props;
	const { t } = useI18n();
	/** 资源管理器视图设置（未注入时用默认值） */
	const viewSettings = useMemo(() => normalizeExplorerViewSettings(settings), [settings]);
	/** 文件嵌套配置（传给模型扁平化） */
	const fileNesting = useMemo(
		() => ({
			enabled: viewSettings.fileNesting,
			expand: viewSettings.fileNestingExpand,
			patterns: viewSettings.fileNestingPatterns,
		}),
		[viewSettings.fileNesting, viewSettings.fileNestingExpand, viewSettings.fileNestingPatterns],
	);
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
	/** 只读根键集合（显式清单优先；未接线 undefined 时不置锁；参考根不可编辑时整组置锁，主根永不置锁） */
	const readOnlyRootSet = useMemo(() => {
		if (readOnlyRootKeys) {
			return new Set(readOnlyRootKeys);
		}
		if (referenceRootsEditable === undefined || referenceRootsEditable === true) {
			return new Set<string>();
		}
		return new Set(roots.filter((r) => r.rootKey !== MAIN_ROOT_KEY).map((r) => r.rootKey));
	}, [readOnlyRootKeys, referenceRootsEditable, roots]);
	/** 失联根键集合（exists=false 的根：灰态展示且不发起 fs 请求） */
	const missingRootKeys = useMemo(() => {
		const set = new Set<string>();
		if (folderMissing) {
			set.add(rootKey ?? roots[0]?.rootKey ?? MAIN_ROOT_KEY);
		}
		roots.forEach((r) => {
			if (!r.exists) {
				set.add(r.rootKey);
			}
		});
		return set;
	}, [roots, folderMissing, rootKey]);
	/** 滚动容器（虚拟列表滚动元素 + 键盘焦点） */
	const containerRef = useRef<HTMLDivElement>(null);
	/** 树是否持有键盘焦点（决定激活/失焦选中色） */
	const [treeFocused, setTreeFocused] = useState(false);
	/** 右键菜单状态（row=null 表示树空白区） */
	const [menu, setMenu] = useState<ExplorerMenuState | null>(null);
	/** 待确认删除（confirmDelete 开启时先弹确认） */
	const [pendingDelete, setPendingDelete] = useState<{ permanent: boolean } | null>(null);
	/** 待确认拖放（confirmDragAndDrop 开启时先弹确认） */
	const [pendingDrop, setPendingDrop] = useState<{
		mode: 'move' | 'copy' | 'import';
		destLabel: string;
		count: number;
		resolve: (ok: boolean) => void;
	} | null>(null);
	/** 待确认的系统剪贴板文件导入（内部剪贴板为空时 Ctrl+V 触发） */
	const [pendingImport, setPendingImport] = useState<{ destRel: string; rootKey: string; paths: string[] } | null>(null);
	/** 系统剪贴板导入请求进行中（确认按钮 loading） */
	const [importing, setImporting] = useState(false);
	/** 过滤输入框即时值（受控） */
	const [filterDraft, setFilterDraft] = useState('');
	/** 生效过滤查询（防抖后落地） */
	const [filterQuery, setFilterQuery] = useState('');
	/** 查找框是否打开（Ctrl+F 打开、Esc 关闭，默认隐藏） */
	const [filterOpen, setFilterOpen] = useState(false);
	/** 过滤输入框引用（Ctrl+F 聚焦 / Esc 后焦点回树用） */
	const filterInputRef = useRef<HTMLInputElement | null>(null);
	/** 过滤防抖计时器 */
	const filterDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	/** 比较基线快照（域级暂存镜像；菜单派发读最新值，不进渲染路径） */
	const compareSelectionRef = useRef<{ rootKey: string; relPath: string; displayName: string } | null>(null);
	/** 系统剪贴板文件路径读取器（内部剪贴板为空时 Ctrl+V 回退） */
	const readClipboardFilePaths = useClipboardFilePaths();
	/** 系统剪贴板导入确认清单（文件名限条展示 + 目标相对目录） */
	const pendingImportSummary = useMemo(
		() => (pendingImport ? summarizeClipboardImport(pendingImport.paths, pendingImport.destRel) : null),
		[pendingImport],
	);

	// 排序偏好（模块级外部 store + localStore 持久化；多实例共享）
	const { sortOrder } = useExplorerSortPrefs();
	// 比较基线（模块级外部 store；快照同步到 ref 供事件回调读取，不进渲染路径）
	const compareSelection = useCompareSelection();
	compareSelectionRef.current = compareSelection;

	/** 过滤输入转发：即时更新 draft 并 200ms 防抖落地 query */
	const handleFilterChange = useCallback((v: string) => {
		setFilterDraft(v);
		if (filterDebounceRef.current) {
			clearTimeout(filterDebounceRef.current);
		}
		filterDebounceRef.current = setTimeout(() => setFilterQuery(v), FILTER_DEBOUNCE_MS);
	}, []);

	/** Esc 清空过滤：还原 draft/query 并还焦点到树容器 */
	const handleFilterEscape = useCallback(() => {
		if (filterDebounceRef.current) {
			clearTimeout(filterDebounceRef.current);
			filterDebounceRef.current = null;
		}
		setFilterDraft('');
		setFilterQuery('');
		setFilterOpen(false);
		containerRef.current?.focus();
	}, []);

	// 卸载清理防抖计时器
	useEffect(() => {
		return () => {
			if (filterDebounceRef.current) {
				clearTimeout(filterDebounceRef.current);
			}
		};
	}, []);

	// Ctrl+F（树容器持有焦点时）聚焦过滤框；编辑器聚焦不受影响（本监听仅挂树容器，不抢全局）
	// info 依赖 folderMissing：失联/恢复切换会整体换挂 TreeScroll 节点，空依赖会让监听挂在已卸载节点上失挂
	useEffect(() => {
		const el = containerRef.current;
		if (!el) {
			return undefined;
		}
		const onKeyDown = (e: KeyboardEvent) => {
			if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
				e.preventDefault();
				e.stopPropagation();
				setFilterOpen(true);
				filterInputRef.current?.focus();
				filterInputRef.current?.select();
			}
		};
		el.addEventListener('keydown', onKeyDown);
		return () => el.removeEventListener('keydown', onKeyDown);
	}, [folderMissing]);

	// 查找框打开后聚焦（Ctrl+F 时输入框尚未挂载，需等渲染完成）
	useEffect(() => {
		if (filterOpen) {
			filterInputRef.current?.focus();
			filterInputRef.current?.select();
		}
	}, [filterOpen]);

	// 数据编排（懒加载/fsEpoch 重拉/reveal 定位/内联编辑状态机；排序接持久化偏好）
	const model = useExplorerModel({
		shell,
		roots,
		fsEpoch,
		sortOrder,
		sortReverse: viewSettings.sortOrderReverse,
		compactFolders: viewSettings.compactFolders,
		filesExcludePatterns: viewSettings.filesExcludePatterns,
		markGitIgnored: viewSettings.excludeGitIgnore,
		visibleRelsByRoot,
		fileNesting,
		persistKey,
		// info 定位根键取激活 tab 归属根（多根树定位到对应子树），缺省回落树焦点根（单根树/旧调用零改动）
		revealTarget: useMemo(() => (selectedRel ? { rootKey: selectedRootKey ?? treeRootKey, rel: selectedRel } : null), [selectedRel, selectedRootKey, treeRootKey]),
		autoRevealExclude: viewSettings.autoRevealExclude,
		onCommitNew: useCallback(
			async (rootKey: string, parentRel: string, name: string, kind: 'file' | 'dir') => {
				const actions = actionsOf(rootKey);
				if (!actions) {
					return false;
				}
				const ok = await actions.createEntry(parentRel, name, kind);
				// VS Code：新建文件后以固定 tab 打开（新建文件夹仅选中）；打开失败不影响新建提交闭环
				if (ok && kind === 'file') {
					try {
						onOpenFile(parentRel ? `${parentRel}/${name}` : name, rootKey);
					} catch {
						// 编辑器基建未就绪等场景：吞掉打开异常，保证 inline 编辑态正常收口
					}
				}
				return ok;
			},
			[actionsOf, onOpenFile],
		),
		onCommitRename: useCallback(
			(rootKey: string, rel: string, isDir: boolean, nextName: string) => {
				const actions = actionsOf(rootKey);
				return actions ? actions.rename(rel, isDir, nextName) : Promise.resolve(false);
			},
			[actionsOf],
		),
	});
	const { rows, expanded, toggleDir, collapseAll, selection, setSelection, inlineEdit, ensureDirLoaded, refresh, expandDir, toggleExpandedKey, truncatedTotal } = model;

	// 工作区切换清空撤销日志（旧工作区路径不再适用）
	useEffect(() => {
		clearExplorerUndoJournal();
	}, [persistKey]);

	// 撤销/重做键盘执行器（成功后重拉已加载目录；提示由日志条目闭包发出）
	const { runUndo, runRedo } = useExplorerUndoKeys({ refresh });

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

	// 拖拽编排（仓内移动/仓外导入/投放高亮/悬停 500ms 自动展开；按行所属根解析动作与根键）
	const dnd = useExplorerDragDrop({
		rows: visibleRows,
		selection,
		actionsOfRow: useCallback((row: ExplorerRow | null) => actionsOf(row?.node.rootKey), [actionsOf]),
		rootKeyOfRow: useCallback((row: ExplorerRow | null) => row?.node.rootKey ?? focusRootKey, [focusRootKey]),
		shell,
		expanded,
		ensureDirLoaded,
		toggleDir,
		refresh,
		enabled: viewSettings.enableDragAndDrop,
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
			(info: { mode: 'move' | 'copy' | 'import'; destLabel: string; count: number }) =>
				new Promise<boolean>((resolve) => {
					if (!viewSettings.confirmDragAndDrop) {
						resolve(true);
						return;
					}
					setPendingDrop({ ...info, resolve });
				}),
			[viewSettings.confirmDragAndDrop],
		),
		onReorderRoots,
		reorderableRootKeys,
		resolveAbsPath,
	});

	/** 行 key → 索引映射（事件委托定位） */
	const keyIndex = useMemo(() => {
		const m = new Map<string, number>();
		visibleRows.forEach((r, i) => m.set(r.key, i));
		return m;
	}, [visibleRows]);

	/** 行标签快照（type-ahead 读取最新 rows） */
	const rowsRef = useRef(visibleRows);
	rowsRef.current = visibleRows;
	/** type-ahead 匹配器（800ms 重置） */
	const typeAheadRef = useRef(createTypeAhead(() => rowsRef.current.map((r) => r.node.name)));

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

	/** 由事件目标定位行（容器级事件委托） */
	const rowFromEvent = useCallback(
		(e: { target: EventTarget | null }): { index: number; row: ExplorerRow } | null => {
		const el = (e.target as HTMLElement | null)?.closest('[data-key]');
		if (!el) {
			return null;
		}
		const idx = keyIndex.get(el.getAttribute('data-key') ?? '');
		return idx === undefined ? null : { index: idx, row: visibleRows[idx] };
	},
		[keyIndex, visibleRows],
	);

	/** 聚焦并单选指定索引行 */
	const focusIndex = useCallback(
		(index: number) => {
			const row = visibleRows[Math.max(0, Math.min(visibleRows.length - 1, index))];
			if (row) {
				setSelection({ focusKey: row.key, selected: new Set([row.key]), anchorKey: row.key });
			}
		},
		[visibleRows, setSelection],
	);

	/** 行是否处于展开态（目录查展开集合；文件嵌套按 expand 默认值切换折叠标记） */
	const isRowExpanded = useCallback(
		(row: ExplorerRow): boolean => {
			if (row.isTruncationMarker) {
				return false;
			}
			if (row.node.kind === 'dir') {
				return expanded.has(row.key);
			}
			if (row.nestedCount > 0) {
				return viewSettings.fileNestingExpand
					? !expanded.has(nestCollapsedKey(row.key))
					: expanded.has(row.key);
			}
			return false;
		},
		[expanded, viewSettings.fileNestingExpand],
	);

	/** 切换行展开（目录走懒加载；文件嵌套行仅改展开集合） */
	const toggleRowExpanded = useCallback(
		(row: ExplorerRow) => {
			if (row.isTruncationMarker) {
				return;
			}
			if (row.node.kind === 'dir') {
				// 展开未加载目录：先标记行加载中（模型加载完成后按 loaded 收口）
				if (!expanded.has(row.key) && !row.node.loaded) {
					markPendingDir(row.key);
				}
				toggleDir(row.node.rootKey, row.node.rel);
				return;
			}
			if (row.nestedCount > 0) {
				toggleExpandedKey(viewSettings.fileNestingExpand ? nestCollapsedKey(row.key) : row.key);
			}
		},
		[toggleDir, toggleExpandedKey, viewSettings.fileNestingExpand, expanded, markPendingDir],
	);

	/** 点击是否落在展开箭头上（arrow 区域优先展开/折叠，不触发打开） */
	const isTwistieTarget = useCallback(
		(target: EventTarget | null) => Boolean((target as HTMLElement | null)?.closest('.monaco-tl-twistie')),
		[],
	);

	/** 单击：选择语义 + 文件打开/目录展开（按 openMode/expandMode 设置分派） */
	const onRowClick = useCallback(
		(e: React.MouseEvent) => {
			// 内联输入框内的点击不参与树选择
			if ((e.target as HTMLElement | null)?.closest('input')) {
				return;
			}
			// 双击的第二段点击交给双击处理器，避免目录展开/文件打开被执行两次
			if (e.detail > 1) {
				return;
			}
			const hit = rowFromEvent(e);
			if (!hit) {
				// 空白区单选清除（编辑器资源管理器空白点击语义）
				setSelection({ focusKey: null, selected: new Set(), anchorKey: null });
				containerRef.current?.focus();
				return;
			}
			if (inlineEdit.edit) {
				return;
			}
			setSelection(applyRowClick(visibleRows, selection, hit.index, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey }));
			// 点击后焦点收拢到树容器（行 draggable 时浏览器在 mousedown 阶段把焦点重置回 body）
			if (document.activeElement !== containerRef.current && !document.querySelector('.monaco-inputbox input')) {
				containerRef.current?.focus();
			}
			if (e.shiftKey || hit.row.isTruncationMarker) {
				return;
			}
			const twistie = isTwistieTarget(e.target);
			// Ctrl/Cmd+单击文件：在侧边打开（编辑器资源管理器资源导航语义）
			if ((e.ctrlKey || e.metaKey) && hit.row.node.kind === 'file') {
				actionsOf(hit.row.node.rootKey)?.openToSide(hit.row.node.rel);
				return;
			}
			if (e.ctrlKey || e.metaKey) {
				return;
			}
			if (hit.row.node.kind === 'dir' || hit.row.nestedCount > 0) {
				if (twistie || viewSettings.expandMode === 'singleClick') {
					toggleRowExpanded(hit.row);
				}
				return;
			}
			if (viewSettings.openMode === 'singleClick') {
				onOpenFile(hit.row.node.rel, hit.row.node.rootKey);
			}
		},
		[
			rowFromEvent,
			inlineEdit.edit,
			visibleRows,
			selection,
			setSelection,
			isTwistieTarget,
			actionsOf,
			viewSettings.expandMode,
			viewSettings.openMode,
			toggleRowExpanded,
			onOpenFile,
		],
	);

	/** 双击：文件固定打开；目录在 doubleClick 展开模式下切换（单击模式已处理，避免二次反转） */
	const onRowDoubleClick = useCallback(
		(e: React.MouseEvent) => {
			// 内联输入框内的双击不触发树新建
			if ((e.target as HTMLElement | null)?.closest('input')) {
				return;
			}
			const hit = rowFromEvent(e);
			if (!hit) {
				// 空白区双击新建文件（workbench.list.scrollByPage=false 语义）
				if (actionsOf(focusRootKey)) {
					inlineEdit.begin({ kind: 'new-file', parentRel: '', rootKey: focusRootKey });
				}
				return;
			}
			if (hit.row.isTruncationMarker) {
				return;
			}
			if (hit.row.node.kind === 'dir' || hit.row.nestedCount > 0) {
				if (viewSettings.expandMode === 'doubleClick' && !isTwistieTarget(e.target)) {
					toggleRowExpanded(hit.row);
				}
				return;
			}
			onOpenFile(hit.row.node.rel, hit.row.node.rootKey, { pinned: true });
		},
		[
			rowFromEvent,
			actionsOf,
			focusRootKey,
			inlineEdit,
			viewSettings.expandMode,
			isTwistieTarget,
			toggleRowExpanded,
			onOpenFile,
		],
	);

	/** 中键：文件固定打开，目录展开（编辑器资源管理器中键固定语义） */
	const onRowAuxClick = useCallback(
		(e: React.MouseEvent) => {
			if (e.button !== 1) {
				return;
			}
			const hit = rowFromEvent(e);
			if (!hit || hit.row.isTruncationMarker) {
				return;
			}
			e.preventDefault();
			if (hit.row.node.kind === 'dir') {
				toggleRowExpanded(hit.row);
			} else {
				onOpenFile(hit.row.node.rel, hit.row.node.rootKey, { pinned: true });
			}
		},
		[rowFromEvent, toggleRowExpanded, onOpenFile],
	);

	/** 右键：未选中行先单选该行（VS Code 语义）并打开菜单 */
	const onRowContextMenu = useCallback(
		(e: React.MouseEvent) => {
			const hit = rowFromEvent(e);
			if (!hit) {
				return;
			}
			e.preventDefault();
			e.stopPropagation();
			if (!selection.selected.has(hit.row.key)) {
				setSelection({ focusKey: hit.row.key, selected: new Set([hit.row.key]), anchorKey: hit.row.key });
			}
			setMenu({ x: e.clientX, y: e.clientY, row: hit.row.isTruncationMarker ? null : hit.row });
		},
		[rowFromEvent, selection.selected, setSelection],
	);

	/** 焦点移到当前行的父行（压缩链祖先向上爬到首个有行的节点） */
	const focusParentOf = useCallback(
		(row: ExplorerRow) => {
			/** 祖先节点游标 */
			let ancestor = row.node.parent;
			while (ancestor) {
				const idx = keyIndex.get(`${ancestor.rootKey}:${ancestor.rel}`);
				if (idx !== undefined) {
					focusIndex(idx);
					return;
				}
				ancestor = ancestor.parent;
			}
		},
		[keyIndex, focusIndex],
	);

	/** 剪贴板动作（copy/cut 写共享剪贴板，仅限焦点根内条目；paste 到焦点目录，cut 成功后清空剪贴板） */
	const handleClipboard = useCallback(
		(op: 'copy' | 'cut' | 'paste', curRow: ExplorerRow | null) => {
			const contextRootKey = curRow?.node.rootKey ?? focusRootKey;
			if (op === 'paste') {
				const actions = actionsOf(contextRootKey);
				if (!actions) {
					return;
				}
				/** 下拉落点目录：目录行=自身；文件行=父目录；空白区=根 */
				const dest = curRow ? (curRow.node.kind === 'dir' ? curRow.node.rel : curRow.node.parent?.rel ?? '') : '';
				const hasInternalClipboard = clipboard !== null && clipboard.items.length > 0;
				if (hasInternalClipboard) {
					// 跨根剪贴板不参与本根粘贴（与跨根拖拽同口径）
					if (clipboard.rootKey !== contextRootKey) {
						return;
					}
					void actions.pasteEntries(dest, clipboard.mode, clipboard.items, {}).then((result) => {
						// info 仅全部完成才清空剪切剪贴板；部分失败保留剪贴板供用户重试
						if (result.ok === true) {
							if (clipboard.mode === 'cut') {
								setClipboard(null);
							}
							return;
						}
						if (result.failed.length > 0) {
							notifyError?.(
								t(clipboard.mode === 'cut' ? 'explorer.moveFailedCount' : 'explorer.pasteFailedCount', {
									count: result.failed.length,
								}),
							);
						}
					});
					return;
				}
				// 内部剪贴板为空：回退读取系统剪贴板文件并弹确认
				void readClipboardFilePaths().then((paths) => {
					if (paths.length > 0) {
						setPendingImport({ destRel: dest, rootKey: contextRootKey, paths });
					}
				});
				return;
			}
			if (!setClipboard || selection.selected.size === 0) {
				return;
			}
			// 剪切/复制仅收焦点根内条目（跨根剪贴板禁用，与跨根拖拽同口径）
			const items = [...selection.selected]
				.map((k) => keyIndex.get(k))
				.filter((i): i is number => i !== undefined)
				.filter((i) => !visibleRows[i].isTruncationMarker && visibleRows[i].node.rootKey === contextRootKey)
				.map((i) => ({ rel: visibleRows[i].node.rel, isDir: visibleRows[i].node.kind === 'dir' }));
			if (items.length === 0) {
				return;
			}
			setClipboard({ mode: op, items, rootKey: contextRootKey });
		},
		[actionsOf, focusRootKey, clipboard, setClipboard, selection.selected, keyIndex, visibleRows, readClipboardFilePaths, notifyError, t],
	);

	/** 取消剪切态（优先走上层回调，缺省直接清空共享剪贴板） */
	const handleCancelCut = useCallback(() => {
		if (onCancelCut) {
			onCancelCut();
			return;
		}
		setClipboard(null);
	}, [onCancelCut, setClipboard]);

	/** 确认导入系统剪贴板文件到目标目录（复用 importEntries 链路并刷新树） */
	const handleConfirmImportClipboard = useCallback(async () => {
		if (!pendingImport) {
			return;
		}
		const actions = actionsOf(pendingImport.rootKey);
		if (!actions) {
			setPendingImport(null);
			return;
		}
		setImporting(true);
		try {
			const ok = await actions.importEntries(pendingImport.destRel, pendingImport.paths);
			if (ok) {
				refresh();
			}
		} finally {
			setImporting(false);
			setPendingImport(null);
		}
	}, [pendingImport, actionsOf, refresh]);

	/** 菜单落点目录：目录行=自身；文件行=父目录；空白区=仓根 */
	const menuDestOf = useCallback((row: ExplorerRow | null) => (row ? (row.node.kind === 'dir' ? row.node.rel : row.node.parent?.rel ?? '') : ''), []);

	/** 删除当前选中集（permanent=true 永久删除；confirmDelete 开启时先确认；按根分组分派） */
	const deleteSelection = useCallback(
		(permanent: boolean, skipConfirm = false) => {
			if (selection.selected.size === 0) {
				return;
			}
			if (viewSettings.confirmDelete && !skipConfirm) {
				setPendingDelete({ permanent });
				return;
			}
			/** 被删集行索引（升序；截断标记行排除） */
			const indices = [...selection.selected]
				.map((k) => keyIndex.get(k))
				.filter((i): i is number => i !== undefined)
				.filter((i) => !visibleRows[i].isTruncationMarker)
				.sort((a, b) => a - b);
			if (indices.length === 0) {
				return;
			}
			// 按根分组分派（多根合并树：各根动作桥独立；失败任一组即视为未成功）
			const relsByRoot = new Map<string, string[]>();
			indices.forEach((i) => {
				const rootKey = visibleRows[i].node.rootKey;
				const list = relsByRoot.get(rootKey);
				if (list) {
					list.push(visibleRows[i].node.rel);
				} else {
					relsByRoot.set(rootKey, [visibleRows[i].node.rel]);
				}
			});
			const rels = indices.map((i) => visibleRows[i].node.rel);
			// 焦点转移目标（同步计算，key 路径派生跨 fsEpoch 刷新稳定）：被删集首行之后首个非被删行，
			// 若与其同父（下一兄弟）则聚焦；否则（无兄弟）回退父目录行
			const anchorRow = visibleRows[indices[0]];
			/** 被删集首行的目录后代前缀 */
			const prefix = `${anchorRow.node.rel}/`;
			/** 焦点目标行 */
			let target: ExplorerRow | null = null;
			for (let i = indices[0] + 1; i < visibleRows.length; i++) {
				const r = visibleRows[i];
				if (rels.includes(r.node.rel) || r.node.rel.startsWith(prefix)) {
					continue;
				}
				if (r.node.parent === anchorRow.node.parent) {
					target = r;
				}
				break;
			}
			if (!target && anchorRow.node.parent) {
				target = visibleRows.find((r) => r.node === anchorRow.node.parent) ?? null;
			}
			void Promise.all(
				[...relsByRoot.entries()].map(([rootKey, groupRels]) => {
					const actions = actionsOf(rootKey);
					if (!actions) {
						return Promise.resolve(false);
					}
					return permanent ? actions.deletePermanentEntries(groupRels) : actions.trashEntries(groupRels);
				}),
			).then((results) => {
				if (results.every(Boolean)) {
					if (target) {
						setSelection({ focusKey: target.key, selected: new Set([target.key]), anchorKey: target.key });
					} else {
						focusIndex(keyIndex.get(selection.focusKey ?? '') ?? -1);
					}
				}
			});
		},
		[actionsOf, selection.selected, selection.focusKey, keyIndex, visibleRows, focusIndex, setSelection, viewSettings.confirmDelete],
	);

	/** 添加到对话（newChat=true 新建对话；B7.2 IDE 保留动作；rootKey 决定使用哪根动作桥；label 为 chip 文案覆盖） */
	const handleAddToChat = useCallback(
		(rel: string, isDir: boolean, newChat: boolean, rootKey: string, label?: string) => {
			const actions = actionsOf(rootKey);
			if (!actions) {
				return;
			}
			if (newChat) {
				actions.addToNewChat(rel, isDir, label);
			} else {
				actions.addToChat(rel, isDir, label);
			}
		},
		[actionsOf],
	);

	/** 关闭右键菜单 */
	const closeMenu = useCallback(() => setMenu(null), []);

	/** 暂存当前文件为比较基线（文件名作菜单展示名） */
	const handleSelectForCompare = useCallback((sel: { rootKey: string; relPath: string; displayName: string }) => {
		setCompareSelection(sel);
	}, []);

	/** 与基线比较（disabled=true 跨根：置灰项不派发）；同根读取两文件走现成 diff tab 通道 */
	const handleCompareWith = useCallback(
		(disabled: boolean) => {
			if (disabled || !menu || !menu.row || menu.row.node.kind !== 'file') {
				return;
			}
			const sel = compareSelectionRef.current;
			if (!sel) {
				return;
			}
			const target = menu.row.node;
			void actionsOf(target.rootKey)?.compareFiles({ relPath: sel.relPath, rootKey: sel.rootKey }, { relPath: target.rel, rootKey: target.rootKey });
			clearCompareSelection();
		},
		[menu, actionsOf],
	);

	/** 右键菜单动作闭包集（按当前菜单目标所属根接线到树动作；菜单组件只负责渲染） */
	const menuRunner = useMemo<ExplorerMenuRunner | null>(() => {
		const row = menu?.row ?? null;
		/** 菜单目标所属根键（空白区=焦点根） */
		const menuRootKey = row?.node.rootKey ?? focusRootKey;
		const actions = actionsOf(menuRootKey);
		if (!actions) {
			return null;
		}
		const dest = menuDestOf(row);
		return {
			newFile: () => inlineEdit.begin({ kind: 'new-file', parentRel: dest, rootKey: menuRootKey }),
			newFolder: () => inlineEdit.begin({ kind: 'new-dir', parentRel: dest, rootKey: menuRootKey }),
			openToSide: () => {
				if (row) {
					actions.openToSide(row.node.rel);
				}
			},
			openInBrowser: () => {
				if (row) {
					actions.openInBrowser(row.node.rel);
				}
			},
			openWithEditor: () => {
				// 内置编辑器：走树内打开链路（与单击/双击同一接线，不经过系统默认程序）
				if (row) {
					onOpenFile(row.node.rel, row.node.rootKey);
				}
			},
			openWithSystem: () => {
				// 系统默认程序：主进程 shell.openPath 语义
				if (row) {
					void actions.openWithDefault(row.node.rel);
				}
			},
			revealInOs: () => actions.revealInOs(row?.node.rel ?? ''),
			openInTerminal: () => actions.openInTerminal(dest, menuRootKey),
			openInExternalEditor: () => {
				if (row) {
					void actions.openInExternalEditor(row.node.rel, menuRootKey);
				}
			},
			findInFolder: () => onFindInFolder(dest, menuRootKey),
			cut: () => handleClipboard('cut', row),
			copy: () => handleClipboard('copy', row),
			paste: () => handleClipboard('paste', row),
			copyPath: () => {
				if (row) {
					actions.copyAbsolutePath(row.node.rel);
				}
			},
			copyRelativePath: () => {
				if (row) {
					actions.copyRelativePath(row.node.rel);
				}
			},
			rename: () => {
				if (row) {
					setMenu(null);
					inlineEdit.begin({ kind: 'rename', rel: row.node.rel, isDir: row.node.kind === 'dir', initial: row.node.name, rootKey: menuRootKey });
				}
			},
			trash: () => deleteSelection(false),
			deletePermanent: () => deleteSelection(true),
		};
	// menuRunner 依赖（openWithEditor 走 onOpenFile 内开链路）
	}, [actionsOf, focusRootKey, menu, menuDestOf, onFindInFolder, inlineEdit, handleClipboard, deleteSelection, onOpenFile]);

	/** 键盘语义分派（B4.1-B4.9 + type-ahead） */
	const onKeyDown = useCallback(
		(e: React.KeyboardEvent) => {
			// 内联编辑中不处理树级键盘（输入行自身接管 Enter/Escape/F2）
			if (inlineEdit.edit) {
				return;
			}
			const action = dispatchKey(e.key, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey });
			const cur = selection.focusKey ? keyIndex.get(selection.focusKey) ?? -1 : -1;
			const curRow = cur >= 0 ? visibleRows[cur] : null;
			// 压缩链行：←/→ 优先段间移动、Home/End 直落首末段，边界退化为原有树行为
			if (curRow && curRow.trail.length > 1) {
				const segAction =
					action.type === 'expand-or-descend' || action.type === 'collapse-or-ascend' || action.type === 'focus-first' || action.type === 'focus-last'
						? action.type
						: null;
				if (segAction && segmentNav.applyKey(curRow.key, curRow.trail.length, segAction)) {
					e.preventDefault();
					return;
				}
			}
			switch (action.type) {
				case 'focus-move': {
					const base = cur < 0 ? (action.delta > 0 ? -1 : 0) : cur;
					focusIndex(base + action.delta);
					e.preventDefault();
					return;
				}
				case 'focus-first': {
					focusIndex(0);
					e.preventDefault();
					return;
				}
				case 'focus-last': {
					focusIndex(visibleRows.length - 1);
					e.preventDefault();
					return;
				}
				case 'expand-or-descend': {
					if (curRow && (curRow.node.kind === 'dir' || curRow.nestedCount > 0) && !isRowExpanded(curRow)) {
						toggleRowExpanded(curRow);
					} else {
						focusIndex(cur + 1);
					}
					e.preventDefault();
					return;
				}
				case 'collapse-or-ascend': {
					if (curRow && (curRow.node.kind === 'dir' || curRow.nestedCount > 0) && isRowExpanded(curRow)) {
						toggleRowExpanded(curRow);
					} else if (curRow) {
						focusParentOf(curRow);
					}
					e.preventDefault();
					return;
				}
				case 'open': {
					if (curRow && !curRow.isTruncationMarker) {
						if (curRow.node.kind === 'dir') {
							toggleRowExpanded(curRow);
						} else {
							onOpenFile(curRow.node.rel, curRow.node.rootKey);
						}
					}
					e.preventDefault();
					return;
				}
				case 'begin-rename': {
					if (curRow && !curRow.isTruncationMarker && selection.selected.size === 1) {
						inlineEdit.begin({ kind: 'rename', rel: curRow.node.rel, isDir: curRow.node.kind === 'dir', initial: curRow.node.name, rootKey: curRow.node.rootKey });
					}
					e.preventDefault();
					return;
				}
				case 'begin-delete': {
					deleteSelection(false);
					e.preventDefault();
					return;
				}
				case 'clipboard': {
					handleClipboard(action.op, curRow);
					e.preventDefault();
					return;
				}
				case 'undo': {
					runUndo();
					e.preventDefault();
					return;
				}
				case 'redo': {
					runRedo();
					e.preventDefault();
					return;
				}
				case 'escape': {
					// 优先级：分段焦点清除 → 剪切态取消 → 过滤清空（内联编辑在函数入口已提前返回，由输入行自身接管）
					if (segmentNav.state) {
						segmentNav.clear();
						e.preventDefault();
						return;
					}
					if (clipboard?.mode === 'cut') {
						handleCancelCut();
						e.preventDefault();
						return;
					}
					if (filterOpen || filterDraft !== '') {
						handleFilterEscape();
						e.preventDefault();
						return;
					}
					inlineEdit.cancel();
					return;
				}
				default:
					break;
			}
			// type-ahead：可打印单字符命中行
			if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
				const hit = typeAheadRef.current.onChar(e.key);
				if (hit !== null) {
					focusIndex(hit);
					e.preventDefault();
				}
			}
		},
		[inlineEdit, selection, keyIndex, visibleRows, isRowExpanded, toggleRowExpanded, onOpenFile, focusIndex, focusParentOf, handleClipboard, deleteSelection, clipboard, handleCancelCut, filterOpen, filterDraft, handleFilterEscape, runUndo, runRedo, segmentNav],
	);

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

	/** 按根聚合 git 状态（文件级 + .gitignore 忽略标记 → 祖先目录映射；各根独立避免跨根 rel 冲突） */
	const aggregatedByRoot = useMemo(() => {
		const map = new Map<string, Map<string, string>>();
		roots.forEach((r) => {
			/** 合并映射：git 状态优先，未被 git 跟踪的忽略项补 'I'（置灰开关关闭时忽略项不参与装饰） */
			const merged = { ...statusOfRoot(r.rootKey) };
			if (viewSettings.excludeGitIgnore) {
				visibleRows.forEach((row) => {
					if (!row.isTruncationMarker && row.node.rootKey === r.rootKey && row.node.ignored && !merged[row.node.rel]) {
						merged[row.node.rel] = { xy: '!!', label: 'I' };
					}
				});
			}
			map.set(r.rootKey, aggregateDirStatus(merged));
		});
		return map;
	}, [roots, statusOfRoot, visibleRows, viewSettings.excludeGitIgnore]);

	/** git 状态字母 → 本地化状态名（徽标/气泡 title；未知字母返回空串不设 title） */
	const gitStatusName = useCallback(
		(label: string) => {
			const key = GIT_STATUS_I18N_KEYS[label.toUpperCase()];
			return key ? t(key) : '';
		},
		[t],
	);

	/** git 状态字母查询：文件行查所属根状态映射（忽略态回落 I）；目录行自身被忽略回落 I，否则取该根内子树聚合状态 */
	const gitLabelOf = useCallback(
		(row: ExplorerRow) => {
			const rootStatus = statusOfRoot(row.node.rootKey);
			// 自身被 .gitignore 命中且无 git 跟踪状态：文件/目录统一回落 'I'（置灰开关关闭时不回落）
			const direct = rootStatus[row.node.rel]?.label;
			if (direct) {
				return direct;
			}
			if (row.node.ignored && viewSettings.excludeGitIgnore) {
				return 'I';
			}
			if (row.node.kind === 'dir') {
				return dirStatusOf(aggregatedByRoot.get(row.node.rootKey) ?? EMPTY_AGGREGATED, row.node.rel);
			}
			return '';
		},
		[statusOfRoot, aggregatedByRoot, viewSettings.excludeGitIgnore],
	);

	/** 目录行是否展示子项装饰气泡（自身无直接状态、颜色由后代聚合而来） */
	const showBubbleOf = useCallback(
		(row: ExplorerRow) =>
			row.node.kind === 'dir' &&
			!row.node.ignored &&
			!statusOfRoot(row.node.rootKey)[row.node.rel] &&
			Boolean(dirStatusOf(aggregatedByRoot.get(row.node.rootKey) ?? EMPTY_AGGREGATED, row.node.rel)),
		[statusOfRoot, aggregatedByRoot],
	);

	/** 目录行气泡 title（聚合状态本地化名；无状态空串） */
	const bubbleTitleOf = useCallback(
		(row: ExplorerRow) =>
			dirStatusTitleOf(aggregatedByRoot.get(row.node.rootKey) ?? EMPTY_AGGREGATED, row.node.rel, gitStatusName),
		[aggregatedByRoot, gitStatusName],
	);

	/** 焦点行祖先链层数（引导线 active 覆盖；VS Code activeIndentNodes 语义） */
	const activeDepthOf = useCallback((row: ExplorerRow) => (treeFocused && selection.focusKey === row.key ? row.depth : 0), [treeFocused, selection.focusKey]);

	// 失联 folder：灰态提示且不渲染树内容
	if (folderMissing) {
		return (
			<TreeHost>
				<TreeScroll ref={containerRef} className="yuna-explorer" role="tree" data-testid="explorer-tree" data-explorer-tree>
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
			className="yuna-explorer"
			role="tree"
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
			onDragOver={(e) => dnd.onRowDragOver(e, null)}
			onDragLeave={(e) => dnd.onRowDragLeave(e, null)}
			onDrop={(e) => dnd.onRowDrop(e, null)}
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
			<div className="monaco-list-rows" style={{ height: virtualizer.getTotalSize() }}>
				{virtualItems.map((vi) => {
					// 新建输入行（VS Code：作为目标目录最后一个子项内联插入）
					if (inlineNewSpot && vi.index === inlineNewSpot.index) {
						return (
							<div
								key="__inline-new__"
								style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: vi.size, transform: `translateY(${vi.start}px)` }}
							>
								<ExplorerInlineInput state={inlineEdit} depth={inlineNewSpot.depth} />
							</div>
						);
					}
					/** 插入位之后的虚拟行索引回退 1 映射到真实行 */
					const rowIndex = inlineNewSpot && vi.index > inlineNewSpot.index ? vi.index - 1 : vi.index;
					const row = visibleRows[rowIndex];
					// 内联编辑行替换目标行（重命名；按「所属根 + 相对路径」精确匹配：多根同名条目不串行）
					if (inlineEdit.edit && inlineEdit.edit.kind === 'rename' && row.node.rootKey === inlineEdit.edit.rootKey && row.node.rel === inlineEdit.edit.rel) {
						return (
							<div
								key={row.key}
								style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: vi.size, transform: `translateY(${vi.start}px)` }}
							>
								<ExplorerInlineInput state={inlineEdit} depth={row.depth} rowKey={row.key} />
							</div>
						);
					}
					return (
						<ExplorerRowView
							key={row.key}
							row={row}
							selected={selection.selected.has(row.key)}
							focused={selection.focusKey === row.key}
							expanded={isRowExpanded(row)}
							expandable={row.node.kind === 'dir' || row.nestedCount > 0}
							truncationHint={
								row.isTruncationMarker
									? t('explorer.dirTruncated', { total: truncatedTotal(row.node.rootKey, row.node.rel) })
									: undefined
							}
							gitLabel={gitLabelOf(row)}
							gitBadge={row.node.kind === 'file' && gitLabelOf(row) !== 'I' ? gitLabelOf(row) : ''}
							gitStatusName={gitStatusName}
							bubbleTitle={bubbleTitleOf(row)}
							gitColorsEnabled={viewSettings.gitDecorationsColors}
							gitBadgesEnabled={viewSettings.gitDecorationsBadges}
							showBubble={showBubbleOf(row)}
							cut={clipboard?.mode === 'cut' && clipboard.rootKey === row.node.rootKey && clipboard.items.some((i) => i.rel === row.node.rel)}
							missing={missingRootKeys.has(row.node.rootKey) && row.node.rel === ''}
							missingSuffix={missingRootKeys.has(row.node.rootKey) && row.node.rel === '' ? t('app.folderMissingSuffix') : ''}
							activeDepth={activeDepthOf(row)}
							dropTarget={dnd.dropTargetKey === row.key}
							dropPosition={dnd.dropIndicator?.key === row.key ? dnd.dropIndicator.position : undefined}
							matchRanges={highlightByKey.get(row.key) as ExplorerFilterRange[] | undefined}
							matchCount={countByKey.get(row.key)}
							symlinkTitle={t('explorer.symlink')}
							readOnly={readOnlyRootSet.has(row.node.rootKey)}
							readOnlyTitle={t('explorer.readonly')}
							loading={row.node.kind === 'dir' && isRowExpanded(row) && isPendingDir(row.key)}
							loadingTitle={t('explorer.loading')}
							activeSegmentIndex={segmentNav.activeIndexFor(row.key)}
							style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: vi.size, transform: `translateY(${vi.start}px)` }}
							draggable={viewSettings.enableDragAndDrop && Boolean(actionsOf(row.node.rootKey))}
							onDragStart={(e) => dnd.onRowDragStart(e, row)}
							onDragOver={(e) => dnd.onRowDragOver(e, row)}
							onDragLeave={(e) => dnd.onRowDragLeave(e, row)}
							onDrop={(e) => dnd.onRowDrop(e, row)}
							onDragEnd={dnd.onDragEnd}
						/>
					);
				})}
			</div>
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
			{/* 删除确认（explorer.confirmDelete；挂载到窗口根容器） */}
			{pendingDelete !== null ? (
				<EditorThemeModal
					open
					title={pendingDelete.permanent ? t('explorer.ctx.deletePermanently') : t('explorer.ctx.delete')}
					okText={pendingDelete.permanent ? t('explorer.ctx.deletePermanently') : t('common.delete')}
					cancelText={t('common.cancel')}
					okButtonProps={{ danger: true }}
					onOk={() => {
						const pending = pendingDelete;
						setPendingDelete(null);
						deleteSelection(pending.permanent, true);
					}}
					onCancel={() => setPendingDelete(null)}
				>
					<p>{pendingDelete.permanent ? t('explorer.confirmDeletePermanentMain') : t('explorer.confirmDeleteMain')}</p>
				</EditorThemeModal>
			) : null}
			{/* 拖放确认（explorer.confirmDragAndDrop） */}
			{pendingDrop !== null ? (
				<EditorThemeModal
					open
					title={pendingDrop.mode === 'copy' ? t('explorer.confirmCopyTitle') : t('explorer.confirmDragTitle')}
					okText={t('common.confirm')}
					cancelText={t('common.cancel')}
					onOk={() => {
						const pending = pendingDrop;
						setPendingDrop(null);
						pending.resolve(true);
					}}
					onCancel={() => {
						const pending = pendingDrop;
						setPendingDrop(null);
						pending.resolve(false);
					}}
				>
					<p>
						{t(pendingDrop.mode === 'copy' ? 'explorer.confirmDragCopyMain' : 'explorer.confirmDragMain', {
							count: pendingDrop.count,
							dest: pendingDrop.destLabel,
						})}
					</p>
				</EditorThemeModal>
			) : null}
			{/* 系统剪贴板文件导入确认（内部剪贴板为空时 Ctrl+V 触发） */}
			{pendingImport !== null ? (
				<EditorThemeModal
					open
					title={t('explorer.importClipboardTitle')}
					okText={t('common.confirm')}
					cancelText={t('common.cancel')}
					confirmLoading={importing}
					okButtonProps={{ disabled: importing }}
					onOk={() => void handleConfirmImportClipboard()}
					onCancel={() => setPendingImport(null)}
				>
					<p>{t('explorer.confirmImportClipboardFiles', { count: pendingImport.paths.length })}</p>
					{pendingImportSummary ? (
						<>
							<ImportDestLine>
								{t('explorer.confirmImportClipboardDest', { dest: pendingImportSummary.destRel || '/' })}
							</ImportDestLine>
							<ImportNameList>
								{pendingImportSummary.names.map((name, index) => (
									<ImportNameItem key={`${name}:${index}`}>{name}</ImportNameItem>
								))}
							</ImportNameList>
							{pendingImportSummary.overflowCount > 0 ? (
								<ImportOverflowLine>
									{t('explorer.confirmImportClipboardOverflow', { count: pendingImportSummary.overflowCount })}
								</ImportOverflowLine>
							) : null}
						</>
					) : null}
				</EditorThemeModal>
			) : null}
			</TreeScroll>
			<ExplorerScrollbar scrollRef={containerRef} />
		</TreeHost>
	);
});
