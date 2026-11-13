/**
 * useExplorerDragDrop — 资源管理器拖拽编排（仓内移动 + 仓外导入 + 投放反馈）：
 * 仓内多选拖拽移动（自定义 MIME 在途载荷 + 二次门禁）、仓外文件拖入导入（getPathForFile 解析）、
 * 投放行高亮、目录行悬停 500ms 自动展开、窗口级 dragend/drop 兜底清理。
 */

import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
	EXPLORER_DRAG_MIME,
	EXPLORER_DRAGOUT_MIME,
	URI_LIST_MIME,
	buildFileUriList,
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
import type { ExplorerImportItem, ExplorerPasteResult, WorkspaceExplorerActions } from './types';
import type { ExplorerImportOptionsWithOverwrite } from './importOverwrite';
import { describePasteFailure } from './fsErrorText';
import { defaultT, type TFunction } from '../i18n';
import { computeAutoCollapseKeys, type AutoExpandedEntry } from './explorerDragAutoExpand';
import { DRAG_SCROLL_STOP_MS, resolveDragScroll } from './explorerDragAutoScroll';

/** 目录行悬停自动展开延时（VS Code explorer 拖拽悬停展开节奏） */
const HOVER_EXPAND_DELAY = 500;

/** 移动布尔结果 → 结构化粘贴结果（失败项按整批未完成计，供统一提示） */
function moveFailureResult(ok: boolean, items: { rel: string }[]): ExplorerPasteResult {
	if (ok) {
		return { ok: true, moved: [], copied: [], failed: [] };
	}
	return { ok: false, moved: [], copied: [], failed: items.map((item) => item.rel) };
}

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
	/** 是否启用拖拽（explorer.enableDragAndDrop） */
	enabled?: boolean;
	/** 投放落点展示名（确认文案用） */
	describeDest?: (row: ExplorerRow | null) => string;
	/** 投放前确认（explorer.confirmDragAndDrop；返回 false 取消） */
	beforeDrop?: (info: { mode: 'move' | 'copy' | 'import'; destLabel: string; count: number }) => Promise<boolean>;
	/** 根目录重排（多根资源管理器；仅参考根可排） */
	onReorderRoots?: (sourceRootKey: string, targetRootKey: string, position: 'before' | 'after') => void;
	/** 可重排根键集合（主根不参与） */
	reorderableRootKeys?: readonly string[];
	/** 行相对路径 → 绝对路径（树拖出编辑器区开档用；缺失返回 null 且该批不带 uri-list） */
	resolveAbsPath?: (rootKey: string, relPath: string) => string | null;
	/** 只读判定（目标目录/条目命中只读规则时拒绝投放） */
	isReadonlyRel?: (rootKey: string, rel: string, isDir: boolean) => boolean;
	/** 目标目录已有子项名集合（仓外拖入同名冲突预判） */
	existingNamesOf?: (rootKey: string, destRel: string) => Promise<ReadonlySet<string>>;
	/** 同名覆盖确认（返回 true 时以确认名单 overwriteNames 重试） */
	confirmOverwrite?: (info: { names: string[]; destLabel: string }) => Promise<boolean>;
	/** 根重排确认（root→root 拖拽专用） */
	beforeReorderRoots?: (info: {
		sourceRootKey: string;
		targetRootKey: string;
		position: 'before' | 'after';
	}) => Promise<boolean>;
	/** 拖入单个文件后自动打开（explorer.autoOpenDroppedFile） */
	autoOpenDroppedFile?: boolean;
	/** 文件打开回调（自动打开拖入文件用） */
	onOpenFile?: (rel: string, rootKey: string, opts?: { pinned?: boolean; preserveFocus?: boolean }) => void;
	/** 树滚动容器（拖拽边缘自动滚动宿主） */
	scrollContainer?: () => HTMLElement | null;
	/** 错误提示通道（投放失败时与 Ctrl+V 同源提示） */
	notifyError?: (msg: string) => void;
	/** 翻译函数（投放失败文案本地化；缺省使用内置中文） */
	t?: TFunction;
};

/** 事件绑定（row=null 表示树空白区=仓根投放目标） */
export type ExplorerDragDropBinding = {
	/** 当前投放高亮行键（空白区映射到根行键） */
	dropTargetKey: string | null;
	/** 根重排插入线（before/after 目标行） */
	dropIndicator: { key: string; position: 'before' | 'after' } | null;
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
	/** 拖拽开关与确认回调快照（避免事件闭包依赖膨胀） */
	const enabled = p.enabled !== false;
	const describeDest = p.describeDest;
	const beforeDrop = p.beforeDrop;
	const onReorderRoots = p.onReorderRoots;
	const reorderableRootKeys = p.reorderableRootKeys;
	/** 行相对路径 → 绝对路径解析（树拖出 uri-list 构造；上层按根映射注入） */
	const resolveAbsPathRef = useRef(p.resolveAbsPath);
	resolveAbsPathRef.current = p.resolveAbsPath;
	/** 只读判定快照（事件回调内读取最新配置） */
	const isReadonlyRef = useRef(p.isReadonlyRel);
	isReadonlyRef.current = p.isReadonlyRel;
	/** 目标目录已有子项名解析快照 */
	const existingNamesRef = useRef(p.existingNamesOf);
	existingNamesRef.current = p.existingNamesOf;
	/** 同名覆盖确认快照 */
	const confirmOverwriteRef = useRef(p.confirmOverwrite);
	confirmOverwriteRef.current = p.confirmOverwrite;
	/** 根重排确认快照 */
	const beforeReorderRootsRef = useRef(p.beforeReorderRoots);
	beforeReorderRootsRef.current = p.beforeReorderRoots;
	/** 拖入自动打开开关/打开回调快照 */
	const autoOpenDroppedFileRef = useRef(p.autoOpenDroppedFile);
	autoOpenDroppedFileRef.current = p.autoOpenDroppedFile;
	const onOpenFileRef = useRef(p.onOpenFile);
	onOpenFileRef.current = p.onOpenFile;
	/** 树滚动容器解析快照 */
	const scrollContainerRef = useRef(p.scrollContainer);
	scrollContainerRef.current = p.scrollContainer;
	/** 失败提示通道与翻译函数快照 */
	const notifyErrorRef = useRef(p.notifyError);
	notifyErrorRef.current = p.notifyError;
	const tRef = useRef(p.t);
	tRef.current = p.t;
	/** 动作桥快照（回调内按行所属根解析；依赖以函数引用稳定为主） */
	const actionsRef = useRef(actionsOfRow);
	actionsRef.current = actionsOfRow;
	/** 根键解析快照 */
	const rootKeyRef = useRef(rootKeyOfRow);
	rootKeyRef.current = rootKeyOfRow;
	/** 投放高亮行键（null 表示无；空白区映射到根行键） */
	const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);
	/** 根重排插入线状态 */
	const [dropIndicator, setDropIndicator] = useState<{ key: string; position: 'before' | 'after' } | null>(null);
	/** 根重排插入位置镜像（drop 阶段同步读取） */
	const dropPositionRef = useRef<'before' | 'after'>('before');
	/** 悬停自动展开计时器（同目标不重臂；dragleave/drop/dragend 清除） */
	const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	/** 当前悬停行键（同目标连续 dragover 不重臂，保证 500ms 可达） */
	const hoverKeyRef = useRef<string | null>(null);
	/** 本次拖拽已自动展开的条目（显式保存根键与路径，防二次 toggle 收起；dragend 清空） */
	const autoExpandedRef = useRef<AutoExpandedEntry[]>([]);
	/** 展开集合镜像（拖拽结束复原时读取最新态，避免闭包过期） */
	const expandedRef = useRef(expanded);
	expandedRef.current = expanded;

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

	/** 投放落点目录：目录行=自身；文件行=所在目录；空白区=仓根；压缩链段=该段目录 */
	const destDirForRow = useCallback(
		(row: ExplorerRow | null, segmentIndex?: number) => {
			if (!row) {
				return '';
			}
			// info 拖到压缩链某段：以该段目录为目标（最后一段按常规目录/父目录语义）
			if (segmentIndex !== undefined && segmentIndex >= 0 && segmentIndex < row.trail.length) {
				const segment = row.trail[segmentIndex];
				if (segment.kind === 'dir') {
					return segment.rel;
				}
			}
			return dropDirForEntry({ rel: row.node.rel, isDirectory: row.node.kind === 'dir' }, parentRelOf);
		},
		[parentRelOf]
	);

	/** 由拖拽事件目标解析压缩链段索引（未命中返回 undefined） */
	const segmentIndexFromEvent = useCallback((e: DragEvent): number | undefined => {
		const el = (e.target as HTMLElement | null)?.closest?.('[data-segment-index]');
		if (!el) {
			return undefined;
		}
		const raw = el.getAttribute('data-segment-index');
		const index = raw === null ? Number.NaN : Number(raw);
		return Number.isInteger(index) && index >= 0 ? index : undefined;
	}, []);

	/** 边缘自动滚动状态（方向/帧句柄/停止计时） */
	const autoScrollRef = useRef<{
		direction: -1 | 0 | 1;
		step: number;
		rafId: number | null;
		stopTimer: ReturnType<typeof setTimeout> | null;
	}>({ direction: 0, step: 0, rafId: null, stopTimer: null });

	/** 停止边缘自动滚动并清理帧/计时器 */
	const stopAutoScroll = useCallback(() => {
		const state = autoScrollRef.current;
		state.direction = 0;
		if (state.rafId !== null) {
			cancelAnimationFrame(state.rafId);
			state.rafId = null;
		}
		if (state.stopTimer !== null) {
			clearTimeout(state.stopTimer);
			state.stopTimer = null;
		}
	}, []);

	/** 按帧推进滚动（方向为 0 时终止） */
	const runAutoScroll = useCallback(() => {
		const state = autoScrollRef.current;
		if (state.direction === 0) {
			state.rafId = null;
			return;
		}
		const el = scrollContainerRef.current?.() ?? null;
		if (el) {
			el.scrollTop += state.direction * state.step;
		}
		state.rafId = requestAnimationFrame(runAutoScroll);
	}, []);

	/** dragover 时更新自动滚动方向并重置 1000ms 停止计时 */
	const updateAutoScroll = useCallback(
		(e: DragEvent) => {
			const el = scrollContainerRef.current?.() ?? null;
			const state = autoScrollRef.current;
			if (!el) {
				stopAutoScroll();
				return;
			}
			const rect = el.getBoundingClientRect();
			const resolved = resolveDragScroll(e.clientY, rect);
			state.direction = resolved.direction;
			state.step = resolved.step;
			if (resolved.direction !== 0 && state.rafId === null) {
				state.rafId = requestAnimationFrame(runAutoScroll);
			}
			if (state.stopTimer !== null) {
				clearTimeout(state.stopTimer);
			}
			state.stopTimer = setTimeout(() => {
				state.stopTimer = null;
				stopAutoScroll();
			}, DRAG_SCROLL_STOP_MS);
		},
		[runAutoScroll, stopAutoScroll]
	);

	/** 清除悬停自动展开计时 */
	const clearHover = useCallback(() => {
		if (hoverTimerRef.current !== null) {
			clearTimeout(hoverTimerRef.current);
			hoverTimerRef.current = null;
		}
		hoverKeyRef.current = null;
	}, []);

	/**
	 * 复原本次拖拽自动展开的目录（仅原本折叠且当前仍展开的，避免影响用户手动展开）。
	 * @param preserveKeys 保留展开的目录键（投放目标及祖先链；投放后目标需保持可见）
	 */
	const restoreAutoExpanded = useCallback(
		(preserveKeys?: ReadonlySet<string>) => {
			const collapseEntries = computeAutoCollapseKeys(autoExpandedRef.current, expandedRef.current, preserveKeys);
			autoExpandedRef.current = [];
			collapseEntries.forEach((entry) => toggleDir(entry.rootKey, entry.rel));
		},
		[toggleDir],
	);

	/** 重置全部投放视觉态（高亮/计时/自动展开复原/边缘滚动） */
	const resetDragVisual = useCallback(() => {
		clearHover();
		stopAutoScroll();
		restoreAutoExpanded();
		setDropTargetKey(null);
		setDropIndicator(null);
	}, [clearHover, restoreAutoExpanded, stopAutoScroll]);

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

	/**
	 * 行拖拽开始：构造在途载荷（多选整批，单行兜底）并写入自定义 MIME；
	 * 同批写入 uri-list（file:// URI 每行一条）与拖出来源标记，供编辑器区识别「来自树」的拖拽并开档
	 */
	const onRowDragStart = useCallback(
		(e: DragEvent, row: ExplorerRow) => {
			if (!enabled) {
				e.preventDefault();
				return;
			}
			/**
			 * 拖出开档 uri-list 写入（仅文件条目参与：目录拖出按文件打开会产生坏 tab）；
			 * 全部条目可解析绝对路径才写，部分缺失宁可不写防开错档
			 */
			const writeDragOutUris = (items: { rootKey: string; rel: string; isDir: boolean }[]) => {
				const resolve = resolveAbsPathRef.current;
				if (!resolve) {
					return;
				}
				const absPaths: string[] = [];
				for (const item of items) {
					if (item.isDir) {
						continue;
					}
					const abs = resolve(item.rootKey, item.rel);
					if (!abs) {
						return;
					}
					absPaths.push(abs);
				}
				if (absPaths.length === 0) {
					return;
				}
				e.dataTransfer.setData(URI_LIST_MIME, buildFileUriList(absPaths));
				e.dataTransfer.setData(EXPLORER_DRAGOUT_MIME, '');
			};
			// 根行拖拽 = 多根工作区重排（仅参考根参与）
			const isRootRow = row.node.rel === '' && row.node.kind === 'dir';
			if (isRootRow && onReorderRoots && reorderableRootKeys?.includes(row.node.rootKey)) {
				const payload = { rootKey: row.node.rootKey, items: [], isRoot: true };
				setExplorerDragPayload(payload);
				e.dataTransfer.effectAllowed = 'move';
				e.dataTransfer.setData(EXPLORER_DRAG_MIME, serializeExplorerDragPayload(payload));
				return;
			}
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
			// info 折叠的嵌套父文件 ：整组携带其嵌套子文件（落点后由扫描自然恢复嵌套关系）
			const payloadItems = sourceRows.map((r) => ({ rel: r.node.rel, isDir: r.node.kind === 'dir' }));
			const knownRels = new Set(payloadItems.map((item) => item.rel));
			sourceRows.forEach((r) => {
				(r.nestedRels ?? []).forEach((nestedRel) => {
					if (knownRels.has(nestedRel)) {
						return;
					}
					knownRels.add(nestedRel);
					payloadItems.push({ rel: nestedRel, isDir: false });
				});
			});
			const payload = { rootKey, items: payloadItems };
			setExplorerDragPayload(payload);
			e.dataTransfer.effectAllowed = 'copyMove';
			e.dataTransfer.setData(EXPLORER_DRAG_MIME, serializeExplorerDragPayload(payload));
			// 拖出标记与 uri-list：仅文件条目参与（目录开档语义不在本功能范围）
			writeDragOutUris(sourceRows.map((r) => ({ rootKey: r.node.rootKey, rel: r.node.rel, isDir: r.node.kind === 'dir' })));
		},
		[enabled, onReorderRoots, reorderableRootKeys, selection.selected, keyIndex, rows]
	);

	/** 拖入判定与悬停处理（行与空白区共用；row=null 表示焦点根仓根落点） */
	const onRowDragOver = useCallback(
		(e: DragEvent, row: ExplorerRow | null) => {
			// 拖拽中维护边缘自动滚动（与动作桥可用性无关）
			updateAutoScroll(e);
			if (!enabled || !actionsRef.current(row)) {
				return;
			}
			const currentRootKey = rootKeyRef.current(row);
			const dt = e.dataTransfer;
			const types = Array.from(dt.types);
			const internal = isInternalExplorerDrag(types);
			if (!internal && !isExternalFilesDrag(types)) {
				return;
			}
			// 根重排：仅参考根之间、落在根行上下半区
			const rootPayload = internal ? getExplorerDragPayload() : null;
			if (rootPayload?.isRoot) {
				const isRootTarget = row !== null && row.node.rel === '' && row.node.kind === 'dir';
				const allowed =
					isRootTarget &&
					Boolean(onReorderRoots) &&
					rootPayload.rootKey !== row.node.rootKey &&
					Boolean(reorderableRootKeys?.includes(row.node.rootKey));
				if (!allowed) {
					dt.dropEffect = 'none';
					setDropIndicator(null);
					setDropTargetKey(null);
					return;
				}
				e.preventDefault();
				e.stopPropagation();
				const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
				const position = e.clientY > rect.top + rect.height / 2 ? 'after' : 'before';
				dropPositionRef.current = position;
				dt.dropEffect = 'move';
				clearHover();
				setDropTargetKey(null);
				setDropIndicator({ key: row.key, position });
				return;
			}
			const segmentIndex = segmentIndexFromEvent(e);
			const dest = destDirForRow(row, segmentIndex);
			// 只读目标目录拒绝投放
			if (currentRootKey && isReadonlyRef.current?.(currentRootKey, dest, true)) {
				dt.dropEffect = 'none';
				clearHover();
				setDropTargetKey(null);
				return;
			}
			/** 修饰键按下表示复制语义 */
			const copyMode = e.ctrlKey || e.metaKey || e.altKey;
			if (internal) {
				// 在途载荷判定：跨根/自嵌套/无可处理项/截断标记行 → 拒绝光标（不 preventDefault）
				const payload = getExplorerDragPayload();
				if (!payload || row?.isTruncationMarker || !canDropInternalInto({ payload, destDirRel: dest, rootKey: currentRootKey, parentRelOf, copy: copyMode })) {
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
			dt.dropEffect = internal && !(e.ctrlKey || e.metaKey || e.altKey) ? 'move' : 'copy';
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
					/** 是否已记录为本次自动展开 */
					const alreadyAuto = autoExpandedRef.current.some((e) => e.rootKey === rootKey && e.rel === rel);
					if (!alreadyAuto && !expanded.has(key)) {
						autoExpandedRef.current.push({ rootKey, rel });
						void ensureDirLoaded(rootKey, rel).then(() => toggleDir(rootKey, rel));
					}
				}, HOVER_EXPAND_DELAY);
			} else if (!row || row.node.kind !== 'dir') {
				clearHover();
			}
		},
		[enabled, onReorderRoots, reorderableRootKeys, destDirForRow, parentRelOf, clearHover, expanded, ensureDirLoaded, toggleDir, updateAutoScroll, segmentIndexFromEvent]
	);

	/** 拖离：行级清除本行高亮；容器级需确认真正离开树容器（子元素间移动不触发） */
	const onRowDragLeave = useCallback(
		(e: DragEvent, row: ExplorerRow | null) => {
			e.stopPropagation();
			if (row) {
				setDropTargetKey((prev) => (prev === row.key ? null : prev));
				setDropIndicator((prev) => (prev?.key === row.key ? null : prev));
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
				if (!expandedRef.current.has(`${rootKey}:${rel}`)) {
					toggleDir(rootKey, rel);
				}
			});
		},
		[toggleDir]
	);

	/** 放下：仓内=移动/复制（按修饰键），仓外=复制导入（二次门禁与 dragover 判定同源） */
	const onRowDrop = useCallback(
		(e: DragEvent, row: ExplorerRow | null) => {
			e.preventDefault();
			e.stopPropagation();
			const segmentIndex = segmentIndexFromEvent(e);
			const dest = destDirForRow(row, segmentIndex);
			const currentRootKey = rootKeyRef.current(row);
			const actions = actionsRef.current(row);
			clearHover();
			stopAutoScroll();
			// 投放目标及其祖先链保留展开：先复原本次自动展开的其余目录，避免投放后目标被折叠
			const preserveKeys = new Set<string>();
			if (dest !== '') {
				const segments = dest.split('/').filter(Boolean);
				preserveKeys.add(`${currentRootKey}:`);
				segments.forEach((_, index) => {
					preserveKeys.add(`${currentRootKey}:${segments.slice(0, index + 1).join('/')}`);
				});
			}
			restoreAutoExpanded(preserveKeys);
			setDropTargetKey(null);
			// 只读目标目录拒绝投放（拖拽链路二次门禁）
			if (currentRootKey && isReadonlyRef.current?.(currentRootKey, dest, true)) {
				return;
			}
			if (!enabled || !actions) {
				return;
			}
			const dt = e.dataTransfer;
			const types = Array.from(dt.types);
			// 根重排投放（不进入文件移动链路）
			if (isInternalExplorerDrag(types)) {
				const rootPayload = getExplorerDragPayload();
				if (rootPayload?.isRoot) {
					setExplorerDragPayload(null);
					clearHover();
					setDropTargetKey(null);
					setDropIndicator(null);
					const targetRootKey = row && row.node.rel === '' && row.node.kind === 'dir' ? row.node.rootKey : null;
					if (
						targetRootKey &&
						targetRootKey !== rootPayload.rootKey &&
						onReorderRoots &&
						reorderableRootKeys?.includes(targetRootKey)
					) {
						/** 根重排专用确认（不复用普通拖放确认） */
						const position = dropPositionRef.current;
						void (async () => {
							const okConfirm = beforeReorderRootsRef.current
								? await beforeReorderRootsRef.current({
										sourceRootKey: rootPayload.rootKey,
										targetRootKey,
										position,
									})
								: true;
							if (okConfirm) {
								onReorderRoots(rootPayload.rootKey, targetRootKey, position);
							}
						})();
					}
					return;
				}
			}
			/** 落点展示名（确认弹窗文案） */
			const destLabel = describeDest?.(row) ?? (dest || currentRootKey);
			/** 修饰键按下时复制，否则移动 */
			const copyMode = e.ctrlKey || e.metaKey || e.altKey;
			if (isInternalExplorerDrag(types)) {
				// info 在途载荷必须在事件冒泡到 window 兜底清理前同步读取
				const payload = getExplorerDragPayload();
				setExplorerDragPayload(null);
				if (!payload || row?.isTruncationMarker) {
					return;
				}
				// info 二次门禁（与 dragover 判定同源）：兜底拦截跨根投放与目录拖进自身/子目录
				if (!canDropInternalInto({ payload, destDirRel: dest, rootKey: currentRootKey, parentRelOf, copy: copyMode })) {
					return;
				}
				const items = movableDragItems(payload, dest, parentRelOf, copyMode);
				if (items.length === 0) {
					return;
				}
				void (async () => {
					const okConfirm = beforeDrop
						? await beforeDrop({ mode: copyMode ? 'copy' : 'move', destLabel, count: items.length })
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
				void (async () => {
					/** 待导入条目的目标名（同名冲突预判） */
					const incomingNames = absPaths.map((abs) => abs.replace(/\\/g, '/').split('/').pop() ?? abs);
					const existing = existingNamesRef.current
						? await existingNamesRef.current(currentRootKey, dest)
						: null;
					const conflicts = existing ? incomingNames.filter((name) => existing.has(name)) : [];
					/** 确认允许覆盖的冲突条目名（仅这些名允许替换既有条目） */
					let overwriteNames: string[] = [];
					if (conflicts.length > 0) {
						// 无法确认覆盖时按增量命名导入，避免静默覆盖用户文件
						if (!confirmOverwriteRef.current) {
							overwriteNames = [];
						} else {
							const okOverwrite = await confirmOverwriteRef.current({ names: conflicts, destLabel });
							if (!okOverwrite) {
								return;
							}
							overwriteNames = conflicts;
						}
					}
					const okConfirm = beforeDrop
						? await beforeDrop({ mode: 'import', destLabel, count: absPaths.length })
						: true;
					if (!okConfirm) {
						return;
					}
					// info 仅在需要覆盖或自动打开时传第三参，保持既有调用形状
					const wantAutoOpen = Boolean(autoOpenDroppedFileRef.current) && absPaths.length === 1;
					const importOptions: ExplorerImportOptionsWithOverwrite | undefined =
						overwriteNames.length > 0 || wantAutoOpen
							? {
									...(overwriteNames.length > 0 ? { overwriteNames } : {}),
									onImported: (imported: ExplorerImportItem[]) => {
										// info 拖入单个文件且开启自动打开时，固定打开落点文件
										if (!wantAutoOpen || imported.length !== 1) {
											return;
										}
										const landed = imported[0];
										if (landed.isDir) {
											return;
										}
										onOpenFileRef.current?.(landed.rel, currentRootKey, { pinned: true, preserveFocus: true });
									},
							  }
							: undefined;
					const ok = importOptions
						? await actions.importEntries(dest, absPaths, importOptions)
						: await actions.importEntries(dest, absPaths);
					if (ok) {
						expandDest(currentRootKey, dest);
						refresh();
					}
				})();
			}
		},
		[enabled, onReorderRoots, reorderableRootKeys, describeDest, beforeDrop, destDirForRow, parentRelOf, clearHover, shell, expandDest, refresh, restoreAutoExpanded, segmentIndexFromEvent, stopAutoScroll, notifyPasteFailure]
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
