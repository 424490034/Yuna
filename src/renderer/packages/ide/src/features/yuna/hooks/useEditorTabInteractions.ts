/**
 * useEditorTabInteractions — tab 栏交互 hook（域 C）。
 *
 * 承载：滚轮切换（150ms 节流 + Shift/设置门禁）、拖拽悬停 1.5s 自动激活、
 * Ctrl+Tab 快速切换状态机接线。纯判定抽到 tabs/wheelTabSwitch 与 tabs/editorQuickSwitchState。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { shouldSwitchByWheel } from '../components/editor/tabs/wheelTabSwitch';
import { createQuickSwitchMachine } from '../components/editor/tabs/editorQuickSwitchState';
import { resolveDropTargetEdge, type TabInsertEdge } from '../utils/tabInsertEdge';

/** 拖拽悬停自动激活阈值（官方 DRAG_OVER_OPEN_TAB_THRESHOLD=1500ms） */
export const DRAG_OVER_OPEN_TAB_THRESHOLD = 1500;

/** 交互 hook 入参 */
export interface UseEditorTabInteractionsParams {
	/** 组内 tab id 顺序（滚轮切换与 dragover 边界判定用） */
	tabIds: readonly string[];
	/** 当前活动 tab id */
	activeTabId: string | null;
	/** 激活 tab 回调（滚轮/悬停切换落点） */
	onActivateTab: (tabId: string) => void;
	/** 滚轮直接切换设置（workbench.editor.scrollToSwitchTabs 等价项） */
	scrollToSwitchTabs: boolean;
}

/** 交互 hook 返回面 */
export interface EditorTabInteractionsApi {
	/** 滚轮事件处理（React onWheel 接线；返回是否已消费切换） */
	handleWheel: (e: { deltaX: number; deltaY: number; shiftKey: boolean; preventDefault: () => void }) => boolean;
	/** dragover 目标（tabId 或 null） */
	dragOverTabId: string | null;
	/** dragover 插入边（竖线渲染判定） */
	dragOverEdge: TabInsertEdge;
	/** dragover 命中上报（clientX 用于前半/后半判定） */
	handleDragOverTab: (tabId: string, clientX: number, rect: { left: number; width: number }) => void;
	/** dragover 离开清除 */
	handleDragLeaveTab: (tabId: string) => void;
	/** 拖放结束清 dragover（drop/dragend 调用） */
	clearDragOver: () => void;
	/** 悬停自动激活计时驱动（dragover 期间持续调用刷新计时） */
	notifyDragHover: (tabId: string) => void;
	/** 快速切换 overlay 可见 */
	quickSwitchVisible: boolean;
	/** 快速切换列表（MRU 序） */
	quickSwitchItems: readonly string[];
	/** 快速切换当前选中索引 */
	quickSwitchIndex: number;
	/** Ctrl 按下（进入 holding；返回是否弹出 overlay） */
	beginQuickSwitch: (mruTabIds: readonly string[]) => void;
	/** Tab/Shift+Tab 循环（holding 态） */
	navigateQuickSwitch: (direction: 1 | -1) => void;
	/** Ctrl 释放（确认当前项；返回确认 tabId 或 null） */
	commitQuickSwitch: () => string | null;
	/** Esc 取消 */
	cancelQuickSwitch: () => void;
}

/** tab 栏交互 hook */
export function useEditorTabInteractions(params: UseEditorTabInteractionsParams): EditorTabInteractionsApi {
	const { tabIds, activeTabId, onActivateTab, scrollToSwitchTabs } = params;
	// 滚轮节流时间戳（官方 lastMouseWheelEventTime）
	const lastWheelSwitchTimeRef = useRef(0);
	// 拖拽悬停计时器（1.5s 自动激活）
	const dragHoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	// dragover 目标状态（插入竖线渲染源）
	const [dragOverTabId, setDragOverTabId] = useState<string | null>(null);
	const [dragOverClientX, setDragOverClientX] = useState(0);
	const [dragOverRect, setDragOverRect] = useState<{ left: number; width: number } | null>(null);
	// 快速切换 overlay 状态
	const [quickSwitchItems, setQuickSwitchItems] = useState<readonly string[]>([]);
	const [quickSwitchIndex, setQuickSwitchIndex] = useState(0);
	const [quickSwitchVisible, setQuickSwitchVisible] = useState(false);
	// 快速切换机器 ref（持 MRU 列表与选中态）
	const machineRef = useRef<ReturnType<typeof createQuickSwitchMachine> | null>(null);

	// 最新 tab 顺序 ref（滚轮 handler 闭包内读取最新值）
	const tabIdsRef = useRef(tabIds);
	tabIdsRef.current = tabIds;
	const activeTabIdRef = useRef(activeTabId);
	activeTabIdRef.current = activeTabId;

	/** 滚轮切换（节流/门禁判定走纯函数；切换目标=活动位±1，越界不回绕；返回是否已消费） */
	const handleWheel = useCallback(
		(e: { deltaX: number; deltaY: number; shiftKey: boolean; preventDefault: () => void }): boolean => {
			// 门禁/节流/方向判定（官方同参）
			const verdict = shouldSwitchByWheel({
				now: Date.now(),
				lastSwitchTime: lastWheelSwitchTimeRef.current,
				deltaX: e.deltaX,
				deltaY: e.deltaY,
				shiftKey: e.shiftKey,
				scrollToSwitchTabs,
			});
			if (!verdict.switch) {
				return false;
			}
			const ids = tabIdsRef.current;
			const activeIdx = activeTabIdRef.current ? ids.indexOf(activeTabIdRef.current) : -1;
			if (ids.length < 2 || activeIdx < 0) {
				return false;
			}
			const nextIdx = activeIdx + verdict.direction;
			if (nextIdx < 0 || nextIdx >= ids.length) {
				return false;
			}
			// 记录节流时间戳后切换（官方先判后记）
			lastWheelSwitchTimeRef.current = Date.now();
			e.preventDefault();
			onActivateTab(ids[nextIdx]);
			return true;
		},
		[onActivateTab, scrollToSwitchTabs]
	);

	/** dragover 命中：记录目标与几何（边判定素材），并驱动 1.5s 悬停计时 */
	const handleDragOverTab = useCallback((tabId: string, clientX: number, rect: { left: number; width: number }) => {
		setDragOverTabId((prev) => (prev === tabId ? prev : tabId));
		setDragOverClientX(clientX);
		setDragOverRect(rect);
	}, []);

	/** dragover 离开：目标为本 tab 才清除（防止相邻 tab 误清） */
	const handleDragLeaveTab = useCallback((tabId: string) => {
		setDragOverTabId((prev) => (prev === tabId ? null : prev));
	}, []);

	/** 拖放结束清状态 */
	const clearDragOver = useCallback(() => {
		setDragOverTabId(null);
		setDragOverRect(null);
	}, []);

	/** 悬停自动激活：重置 1.5s 计时（官方 dragDuration ≥ 1500 语义） */
	const notifyDragHover = useCallback(
		(tabId: string) => {
			if (dragHoverTimerRef.current != null) {
				clearTimeout(dragHoverTimerRef.current);
			}
			dragHoverTimerRef.current = setTimeout(() => {
				dragHoverTimerRef.current = null;
				// 非激活 tab 才切换（官方 activeEditor !== draggedOverTab 判定）
				if (activeTabIdRef.current !== tabId) {
					onActivateTab(tabId);
				}
			}, DRAG_OVER_OPEN_TAB_THRESHOLD);
		},
		[onActivateTab]
	);

	// 卸载清理计时器
	useEffect(() => {
		return () => {
			if (dragHoverTimerRef.current != null) {
				clearTimeout(dragHoverTimerRef.current);
			}
		};
	}, []);

	/** Ctrl 按下：建机器弹 overlay（空列表不弹） */
	const beginQuickSwitch = useCallback((mruTabIds: readonly string[]) => {
		if (mruTabIds.length === 0) {
			return;
		}
		const machine = createQuickSwitchMachine(mruTabIds);
		machine.onModifierDown();
		machineRef.current = machine;
		setQuickSwitchItems(mruTabIds);
		setQuickSwitchIndex(machine.activeIndex());
		setQuickSwitchVisible(machine.phase() === 'holding');
	}, []);

	/** Tab 循环（holding 态驱动索引） */
	const navigateQuickSwitch = useCallback((direction: 1 | -1) => {
		const machine = machineRef.current;
		if (!machine || machine.phase() !== 'holding') {
			return;
		}
		machine.navigate(direction);
		setQuickSwitchIndex(machine.activeIndex());
	}, []);

	/** Ctrl 释放：确认当前项并关闭 overlay */
	const commitQuickSwitch = useCallback((): string | null => {
		const machine = machineRef.current;
		if (!machine) {
			return null;
		}
		const accepted = machine.onModifierUp();
		setQuickSwitchVisible(false);
		machineRef.current = null;
		return accepted[0] ?? null;
	}, []);

	/** Esc 取消 */
	const cancelQuickSwitch = useCallback(() => {
		machineRef.current?.cancel();
		machineRef.current = null;
		setQuickSwitchVisible(false);
	}, []);

	/** dragover 插入边（memo：由目标索引 + 前后半判定合成） */
	const dragOverEdge = useMemo<TabInsertEdge>(() => {
		if (dragOverTabId == null || dragOverRect == null) {
			return 'none';
		}
		const idx = tabIds.indexOf(dragOverTabId);
		// 前半/后半判定（官方 getTabDragOverLocation：offsetX <= width/2 → left）
		const side = dragOverClientX - dragOverRect.left <= dragOverRect.width / 2 ? 'left' : 'right';
		return resolveDropTargetEdge(idx, tabIds.length, side);
	}, [dragOverTabId, dragOverRect, dragOverClientX, tabIds]);

	return {
		handleWheel,
		dragOverTabId,
		dragOverEdge,
		handleDragOverTab,
		handleDragLeaveTab,
		clearDragOver,
		notifyDragHover,
		quickSwitchVisible,
		quickSwitchItems,
		quickSwitchIndex,
		beginQuickSwitch,
		navigateQuickSwitch,
		commitQuickSwitch,
		cancelQuickSwitch,
	};
}
