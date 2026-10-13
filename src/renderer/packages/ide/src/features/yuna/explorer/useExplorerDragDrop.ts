/**
 * useExplorerDragDrop — 资源管理器拖拽编排（仓内移动 + 仓外导入 + 投放反馈）：
 * 仓内多选拖拽移动（自定义 MIME 在途载荷 + 二次门禁）、仓外文件拖入导入（getPathForFile 解析）、
 * 投放行高亮、目录行悬停 500ms 自动展开、窗口级 dragend/drop 兜底清理。
 */

import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
	EXPLORER_DRAG_MIME,
	canDropInternalInto,
	dropDirForEntry,
	getExplorerDragPayload,
	isExternalFilesDrag,
	isInternalExplorerDrag,
	movableDragItems,
	serializeExplorerDragPayload,
	setExplorerDragPayload,
} from '../utils/explorerDropImport';
import type { ExplorerRow } from './flattenRows';
import type { ExplorerSelectionState } from './behaviorTable';
import type { WorkspaceExplorerActions } from './types';

/** 目录行悬停自动展开延时（VS Code explorer 拖拽悬停展开节奏） */
const HOVER_EXPAND_DELAY = 500;

/** hook 参数 */
export type UseExplorerDragDropParams = {
	/** 可见行（拖拽源条目定位 + 投放落点解析） */
	rows: ExplorerRow[];
	/** 当前选择（拖拽行在多选集合内时整批携带） */
	selection: ExplorerSelectionState;
	/** 动作桥解析（按行所属根取 moveEntries/importEntries；null=该根禁用拖拽与投放） */
	actionsOfRow: (row: ExplorerRow | null) => WorkspaceExplorerActions | null;
	/** 行所属根键解析（row=null 时取焦点根，用于在途载荷根校验与空白区投放） */
	rootKeyOfRow: (row: ExplorerRow | null) => string;
	/** 渲染层 shell（仓外文件经 getPathForFile 解析绝对路径） */
	shell: NonNullable<Window['yunaShell']> | undefined;
	/** 展开集合（键 rootKey:rel；悬停防重与投放成功展开判定） */
	expanded: ReadonlySet<string>;
	/** 确保目录已加载（悬停自动展开前拉取子列表） */
	ensureDirLoaded: (rootKey: string, rel: string) => Promise<void>;
	/** 切换目录展开（悬停自动展开 + 投放成功展开） */
	toggleDir: (rootKey: string, rel: string) => void;
	/** 手动刷新（投放成功后即时重拉已加载目录，等价旧树定向 reloadDirs） */
	refresh: () => void;
};

/** 事件绑定（row=null 表示树空白区=仓根投放目标） */
export type ExplorerDragDropBinding = {
	/** 当前投放高亮行键（空白区映射到根行键） */
	dropTargetKey: string | null;
	/** 行拖拽开始（写 MIME 载荷 + effectAllowed=move；无动作桥/截断标记行拒绝） */
	onRowDragStart: (e: DragEvent, row: ExplorerRow) => void;
	/** 行/空白区拖入（可投放才 preventDefault 并给光标语义；行事件阻止冒泡防双高亮） */
	onRowDragOver: (e: DragEvent, row: ExplorerRow | null) => void;
	/** 行/空白区拖离（清除本行高亮；容器级需确认真正离开） */
	onRowDragLeave: (e: DragEvent, row: ExplorerRow | null) => void;
	/** 行/空白区放下（仓内=移动，仓外=导入；二次门禁兜底） */
	onRowDrop: (e: DragEvent, row: ExplorerRow | null) => void;
	/** 拖拽结束（清在途载荷与投放态） */
	onDragEnd: () => void;
};

/**
 * 拖拽编排 hook。
 * @param p 参数（行/选择/动作桥/根键/shell/展开集/目录加载与刷新回调）
 * @returns 事件绑定与投放高亮键
 */
export function useExplorerDragDrop(p: UseExplorerDragDropParams): ExplorerDragDropBinding {
	const { rows, selection, actionsOfRow, rootKeyOfRow, shell, expanded, ensureDirLoaded, toggleDir, refresh } = p;
	/** 动作桥快照（回调内按行所属根解析；依赖以函数引用稳定为主） */
	const actionsRef = useRef(actionsOfRow);
	actionsRef.current = actionsOfRow;
	/** 根键解析快照 */
	const rootKeyRef = useRef(rootKeyOfRow);
	rootKeyRef.current = rootKeyOfRow;
	/** 投放高亮行键（null 表示无；空白区映射到根行键） */
	const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);
	/** 悬停自动展开计时器（同目标不重臂；dragleave/drop/dragend 清除） */
	const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	/** 当前悬停行键（同目标连续 dragover 不重臂，保证 500ms 可达） */
	const hoverKeyRef = useRef<string | null>(null);
	/** 本次拖拽已自动展开的目录键（防二次 toggle 收起；dragend 清空） */
	const autoExpandedRef = useRef<Set<string>>(new Set());

	/** 行键 → 索引映射（dragStart 整批条目定位） */
	const keyIndex = useMemo(() => {
		const m = new Map<string, number>();
		rows.forEach((r, i) => m.set(r.key, i));
		return m;
	}, [rows]);

	/** 由 rel 推导父目录（rel 恒为正斜杠相对路径；根返回空串） */
	const parentRelOf = useCallback((rel: string) => {
		const i = rel.lastIndexOf('/');
		return i <= 0 ? '' : rel.slice(0, i);
	}, []);

	/** 投放落点目录：目录行=自身；文件行=所在目录；空白区=仓根 */
	const destDirForRow = useCallback(
		(row: ExplorerRow | null) => (row ? dropDirForEntry({ rel: row.node.rel, isDirectory: row.node.kind === 'dir' }, parentRelOf) : ''),
		[parentRelOf]
	);

	/** 清除悬停自动展开计时 */
	const clearHover = useCallback(() => {
		if (hoverTimerRef.current !== null) {
			clearTimeout(hoverTimerRef.current);
			hoverTimerRef.current = null;
		}
		hoverKeyRef.current = null;
	}, []);

	/** 重置全部投放视觉态（高亮/计时/自动展开集合） */
	const resetDragVisual = useCallback(() => {
		clearHover();
		autoExpandedRef.current.clear();
		setDropTargetKey(null);
	}, [clearHover]);

	/** 行拖拽开始：构造在途载荷（多选整批，单行兜底）并写入自定义 MIME */
	const onRowDragStart = useCallback(
		(e: DragEvent, row: ExplorerRow) => {
			const actions = actionsRef.current(row);
			if (!actions || row.isTruncationMarker) {
				e.preventDefault();
				return;
			}
			const rootKey = row.node.rootKey;
			// 拖拽行在多选集合内时整批携带；跨根多选仅携带同根本行所在根的条目（跨根拖拽禁止）
			const sourceRows =
				selection.selected.has(row.key) && selection.selected.size > 1
					? [...selection.selected]
							.map((k) => keyIndex.get(k))
							.filter((i): i is number => i !== undefined)
							.map((i) => rows[i])
							.filter((r) => !r.isTruncationMarker && r.node.rootKey === rootKey)
					: [row];
			const payload = {
				rootKey,
				items: sourceRows.map((r) => ({ rel: r.node.rel, isDir: r.node.kind === 'dir' })),
			};
			setExplorerDragPayload(payload);
			e.dataTransfer.effectAllowed = 'move';
			e.dataTransfer.setData(EXPLORER_DRAG_MIME, serializeExplorerDragPayload(payload));
		},
		[selection.selected, keyIndex, rows]
	);

	/** 拖入判定与悬停处理（行与空白区共用；row=null 表示焦点根仓根落点） */
	const onRowDragOver = useCallback(
		(e: DragEvent, row: ExplorerRow | null) => {
			if (!actionsRef.current(row)) {
				return;
			}
			const currentRootKey = rootKeyRef.current(row);
			const dt = e.dataTransfer;
			const types = Array.from(dt.types);
			const internal = isInternalExplorerDrag(types);
			if (!internal && !isExternalFilesDrag(types)) {
				return;
			}
			const dest = destDirForRow(row);
			if (internal) {
				// 在途载荷判定：跨根/自嵌套/无可移动项/截断标记行 → 拒绝光标（不 preventDefault）
				const payload = getExplorerDragPayload();
				if (!payload || row?.isTruncationMarker || !canDropInternalInto({ payload, destDirRel: dest, rootKey: currentRootKey, parentRelOf })) {
					dt.dropEffect = 'none';
					clearHover();
					setDropTargetKey(null);
					return;
				}
			} else if (row?.isTruncationMarker) {
				dt.dropEffect = 'none';
				return;
			}
			e.preventDefault();
			// 行内事件阻止冒泡：否则树容器（仓根投放目标）同时进入投放态形成双重高亮
			e.stopPropagation();
			dt.dropEffect = internal ? 'move' : 'copy';
			setDropTargetKey(row ? row.key : `${currentRootKey}:`);
			// 目录行悬停 500ms 自动展开（同目标不重臂；已展开/已自动展开不重复 toggle）
			if (row && row.node.kind === 'dir' && hoverKeyRef.current !== row.key) {
				clearHover();
				hoverKeyRef.current = row.key;
				const rel = row.node.rel;
				const rootKey = currentRootKey;
				hoverTimerRef.current = setTimeout(() => {
					hoverKeyRef.current = null;
					const key = `${rootKey}:${rel}`;
					if (!autoExpandedRef.current.has(key) && !expanded.has(key)) {
						autoExpandedRef.current.add(key);
						void ensureDirLoaded(rootKey, rel).then(() => toggleDir(rootKey, rel));
					}
				}, HOVER_EXPAND_DELAY);
			} else if (!row || row.node.kind !== 'dir') {
				clearHover();
			}
		},
		[destDirForRow, parentRelOf, clearHover, expanded, ensureDirLoaded, toggleDir]
	);

	/** 拖离：行级清除本行高亮；容器级需确认真正离开树容器（子元素间移动不触发） */
	const onRowDragLeave = useCallback(
		(e: DragEvent, row: ExplorerRow | null) => {
			e.stopPropagation();
			if (row) {
				setDropTargetKey((prev) => (prev === row.key ? null : prev));
				if (hoverKeyRef.current === row.key) {
					clearHover();
				}
				return;
			}
			if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
				resetDragVisual();
			}
		},
		[clearHover, resetDragVisual]
	);

	/** 投放成功后展开目标目录（已展开则跳过，防 toggle 收起） */
	const expandDest = useCallback(
		(rootKey: string, dest: string) => {
			if (dest !== '' && !expanded.has(`${rootKey}:${dest}`)) {
				toggleDir(rootKey, dest);
			}
		},
		[expanded, toggleDir]
	);

	/** 放下：仓内=移动，仓外=复制导入（二次门禁与 dragover 判定同源） */
	const onRowDrop = useCallback(
		(e: DragEvent, row: ExplorerRow | null) => {
			e.preventDefault();
			e.stopPropagation();
			const dest = destDirForRow(row);
			const currentRootKey = rootKeyRef.current(row);
			const actions = actionsRef.current(row);
			clearHover();
			setDropTargetKey(null);
			if (!actions) {
				return;
			}
			const dt = e.dataTransfer;
			const types = Array.from(dt.types);
			if (isInternalExplorerDrag(types)) {
				// info 在途载荷必须在事件冒泡到 window 兜底清理前同步读取
				const payload = getExplorerDragPayload();
				setExplorerDragPayload(null);
				if (!payload || row?.isTruncationMarker) {
					return;
				}
				// info 二次门禁（与 dragover 判定同源）：兜底拦截跨根投放与目录拖进自身/子目录
				if (!canDropInternalInto({ payload, destDirRel: dest, rootKey: currentRootKey, parentRelOf })) {
					return;
				}
				const items = movableDragItems(payload, dest, parentRelOf);
				if (items.length === 0) {
					return;
				}
				void actions.moveEntries(dest, items).then((ok) => {
					if (ok) {
						expandDest(currentRootKey, dest);
						refresh();
					}
				});
				return;
			}
			if (isExternalFilesDrag(types)) {
				const absPaths: string[] = [];
				for (const file of Array.from(dt.files ?? [])) {
					const abs = shell?.getPathForFile?.(file) ?? null;
					if (abs) {
						absPaths.push(abs);
					}
				}
				if (absPaths.length === 0) {
					return;
				}
				void actions.importEntries(dest, absPaths).then((ok) => {
					if (ok) {
						expandDest(currentRootKey, dest);
						refresh();
					}
				});
			}
		},
		[destDirForRow, parentRelOf, clearHover, shell, expandDest, refresh]
	);

	/** 拖拽结束：清在途载荷与全部投放态（含未成功投放的情况） */
	const onDragEnd = useCallback(() => {
		setExplorerDragPayload(null);
		resetDragVisual();
	}, [resetDragVisual]);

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

	return { dropTargetKey, onRowDragStart, onRowDragOver, onRowDragLeave, onRowDrop, onDragEnd };
}
