/** 会话总览图表交互：指针命中、键盘切换、触屏点按与外部点击收起。 */
import {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	type KeyboardEvent as ReactKeyboardEvent,
	type PointerEvent as ReactPointerEvent,
	type RefObject,
} from 'react';
import {
	findNearestBarIndex,
	type OverviewChartBar,
	type OverviewChartGeometry,
} from '../utils/sessionOverviewChart';

/** 图表交互 hook 入参 */
export interface UseSessionOverviewChartInteractionInput {
	/** 图表几何 */
	readonly geometry: OverviewChartGeometry;
	/** 是否受控 */
	readonly controlled: boolean;
	/** 受控外部激活键 */
	readonly externalActiveKey: string | null;
	/** 激活键变化回调 */
	readonly onActiveKeyChange?: (key: string | null) => void;
}

/** 图表交互 hook 返回值 */
export interface SessionOverviewChartInteraction {
	/** 绘图区引用 */
	readonly plotRef: RefObject<HTMLDivElement | null>;
	/** 当前高亮键（图表自身交互或外部表格联动） */
	readonly highlightedKey: string | null;
	/** 当前高亮柱 */
	readonly highlightedBar: OverviewChartBar | null;
	/** 当前弹层对应的柱 */
	readonly tooltipBar: OverviewChartBar | null;
	/** 绑定到绘图区的指针/键盘事件 */
	readonly pointerHandlers: {
		readonly onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
		readonly onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
		readonly onPointerLeave: (event: ReactPointerEvent<HTMLDivElement>) => void;
		readonly onFocus: () => void;
		readonly onBlur: () => void;
		readonly onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
	};
}

/** 图表交互状态管理 */
export function useSessionOverviewChartInteraction(
	input: UseSessionOverviewChartInteractionInput,
): SessionOverviewChartInteraction {
	const { geometry, controlled, externalActiveKey, onActiveKeyChange } = input;
	/** 绘图区引用 */
	const plotRef = useRef<HTMLDivElement | null>(null);
	/** 非受控内部激活键 */
	const [internalKey, setInternalKey] = useState<string | null>(null);
	/** 当前由图表交互触发的浮层键（外部高亮只亮柱不弹浮层） */
	const [hoverKey, setHoverKey] = useState<string | null>(null);
	/** 当前激活键 */
	const selectedKey = controlled ? externalActiveKey : internalKey;
	/** 当前高亮柱 */
	const highlightedBar = useMemo(
		() => geometry.bars.find((bar) => bar.key === selectedKey) ?? null,
		[geometry.bars, selectedKey],
	);
	/** 当前浮层对应的柱 */
	const tooltipBar = useMemo(
		() => geometry.bars.find((bar) => bar.key === hoverKey) ?? null,
		[geometry.bars, hoverKey],
	);
	/** 供全局指针监听读取的最新状态 */
	const stateRef = useRef({ selectedKey, controlled, onActiveKeyChange });
	stateRef.current = { selectedKey, controlled, onActiveKeyChange };

	/** 更新激活键（受控时只通知外部） */
	const updateActive = useCallback(
		(nextKey: string | null) => {
			if (controlled) {
				onActiveKeyChange?.(nextKey);
			} else {
				setInternalKey(nextKey);
			}
		},
		[controlled, onActiveKeyChange],
	);
	/** 图表交互同时更新高亮与浮层 */
	const selectKey = useCallback(
		(nextKey: string | null) => {
			setHoverKey(nextKey);
			updateActive(nextKey);
		},
		[updateActive],
	);

	useEffect(() => {
		/** 点击/触屏图表外部时收起浮层 */
		const handleDocumentPointerDown = (event: PointerEvent): void => {
			if (stateRef.current.selectedKey === null) {
				return;
			}
			const plot = plotRef.current;
			if (plot && event.target instanceof Node && plot.contains(event.target)) {
				return;
			}
			setHoverKey(null);
			if (stateRef.current.controlled) {
				stateRef.current.onActiveKeyChange?.(null);
			} else {
				setInternalKey(null);
			}
		};
		document.addEventListener('pointerdown', handleDocumentPointerDown, true);
		return () => document.removeEventListener('pointerdown', handleDocumentPointerDown, true);
	}, []);

	/** 鼠标/触控笔移动：按横坐标命中最近柱子 */
	const onPointerMove = useCallback(
		(event: ReactPointerEvent<HTMLDivElement>) => {
			if (event.pointerType === 'touch' || geometry.bars.length === 0) {
				return;
			}
			const index = findNearestBarIndex(event.clientX, event.currentTarget.getBoundingClientRect(), geometry);
			selectKey(index === null ? null : (geometry.bars[index]?.key ?? null));
		},
		[geometry, selectKey],
	);
	/** 触屏/鼠标按下：显示最近柱子 */
	const onPointerDown = useCallback(
		(event: ReactPointerEvent<HTMLDivElement>) => {
			const index = findNearestBarIndex(event.clientX, event.currentTarget.getBoundingClientRect(), geometry);
			selectKey(index === null ? null : (geometry.bars[index]?.key ?? null));
		},
		[geometry, selectKey],
	);
	/** 鼠标/触控笔移出：收起浮层（触屏抬起不立即收起） */
	const onPointerLeave = useCallback(
		(event: ReactPointerEvent<HTMLDivElement>) => {
			if (event.pointerType !== 'touch') {
				selectKey(null);
			}
		},
		[selectKey],
	);
	/** 失焦：收起浮层 */
	const onBlur = useCallback(() => {
		selectKey(null);
	}, [selectKey]);
	/** 键盘聚焦：无浮层时显示当前高亮柱或首柱 */
	const onFocus = useCallback(() => {
		if (hoverKey === null) {
			const targetKey = selectedKey ?? geometry.bars[0]?.key ?? null;
			if (targetKey) {
				selectKey(targetKey);
			}
		}
	}, [geometry.bars, hoverKey, selectKey, selectedKey]);
	/** 键盘切换柱子 */
	const onKeyDown = useCallback(
		(event: ReactKeyboardEvent<HTMLDivElement>) => {
			if (geometry.bars.length === 0) {
				return;
			}
			const currentIndex = selectedKey === null ? -1 : geometry.bars.findIndex((bar) => bar.key === selectedKey);
			let nextIndex = currentIndex;
			if (event.key === 'ArrowRight') {
				nextIndex = currentIndex < 0 ? 0 : Math.min(geometry.bars.length - 1, currentIndex + 1);
			} else if (event.key === 'ArrowLeft') {
				nextIndex = currentIndex < 0 ? geometry.bars.length - 1 : Math.max(0, currentIndex - 1);
			} else if (event.key === 'Home') {
				nextIndex = 0;
			} else if (event.key === 'End') {
				nextIndex = geometry.bars.length - 1;
			} else if (event.key === 'Escape') {
				event.preventDefault();
				selectKey(null);
				return;
			} else {
				return;
			}
			event.preventDefault();
			const nextBar = geometry.bars[nextIndex];
			if (nextBar) {
				selectKey(nextBar.key);
			}
		},
		[geometry.bars, selectKey, selectedKey],
	);
	return {
		plotRef,
		highlightedKey: selectedKey,
		highlightedBar,
		tooltipBar,
		pointerHandlers: { onPointerMove, onPointerDown, onPointerLeave, onFocus, onBlur, onKeyDown },
	};
}
