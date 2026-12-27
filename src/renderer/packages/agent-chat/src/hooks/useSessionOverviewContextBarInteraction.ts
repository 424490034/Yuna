/** 上下文构成条交互：指针命中、键盘切换、触屏点按与外部点击收起。 */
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
import type { SessionContextSegmentKind } from '../utils/sessionContextTimeline';

/** 上下文构成条单段几何 */
export interface ContextBarSegment {
	/** 类别 */
	readonly kind: SessionContextSegmentKind;
	/** 原始 token 数 */
	readonly tokens: number;
	/** 起点（0-100） */
	readonly x: number;
	/** 宽度（0-100） */
	readonly width: number;
}

/** 上下文构成条交互入参 */
export interface UseSessionOverviewContextBarInteractionInput {
	/** 全部分段几何 */
	readonly segments: readonly ContextBarSegment[];
}

/** 上下文构成条交互返回值 */
export interface SessionOverviewContextBarInteraction {
	/** 绘图区引用 */
	readonly barRef: RefObject<HTMLDivElement | null>;
	/** 当前激活类别 */
	readonly activeKind: SessionContextSegmentKind | null;
	/** 当前激活分段 */
	readonly activeSegment: ContextBarSegment | null;
	/** 指针/键盘事件 */
	readonly handlers: {
		readonly onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
		readonly onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
		readonly onPointerLeave: (event: ReactPointerEvent<HTMLDivElement>) => void;
		readonly onFocus: () => void;
		readonly onBlur: () => void;
		readonly onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
	};
}

/** 根据指针横坐标查找分段 */
function findSegmentAt(
	segments: readonly ContextBarSegment[],
	clientX: number,
	rect: DOMRect,
): SessionContextSegmentKind | null {
	if (segments.length === 0 || rect.width <= 0 || !Number.isFinite(clientX)) {
		return null;
	}
	const percent = Math.min(100, Math.max(0, ((clientX - rect.left) / rect.width) * 100));
	for (const segment of segments) {
		if (percent >= segment.x && percent <= segment.x + segment.width) {
			return segment.kind;
		}
	}
	return null;
}

/** 上下文构成条交互状态管理 */
export function useSessionOverviewContextBarInteraction(
	input: UseSessionOverviewContextBarInteractionInput,
): SessionOverviewContextBarInteraction {
	const { segments } = input;
	/** 图表区域引用 */
	const barRef = useRef<HTMLDivElement | null>(null);
	/** 当前激活类别 */
	const [activeKind, setActiveKind] = useState<SessionContextSegmentKind | null>(null);
	/** 当前激活分段 */
	const activeSegment = useMemo(
		() => segments.find((segment) => segment.kind === activeKind) ?? null,
		[activeKind, segments],
	);
	/** 可见区间（仅用于指针与键盘切换） */
	const visibleSegments = useMemo(() => segments.filter((segment) => segment.width > 0), [segments]);
	/** 全局状态引用（点击外部收起） */
	const activeRef = useRef<SessionContextSegmentKind | null>(null);
	activeRef.current = activeKind;
	useEffect(() => {
		const handleDocumentPointerDown = (event: PointerEvent): void => {
			if (activeRef.current === null) {
				return;
			}
			const bar = barRef.current;
			if (bar && event.target instanceof Node && bar.contains(event.target)) {
				return;
			}
			setActiveKind(null);
		};
		document.addEventListener('pointerdown', handleDocumentPointerDown, true);
		return () => document.removeEventListener('pointerdown', handleDocumentPointerDown, true);
	}, []);
	/** 更新激活类别 */
	const updateActive = useCallback((next: SessionContextSegmentKind | null) => {
		setActiveKind(next);
	}, []);
	/** 指针移动命中分段 */
	const onPointerMove = useCallback(
		(event: ReactPointerEvent<HTMLDivElement>) => {
			if (event.pointerType === 'touch') {
				return;
			}
			const rect = event.currentTarget.getBoundingClientRect();
			setActiveKind(findSegmentAt(segments, event.clientX, rect));
		},
		[segments],
	);
	/** 指针按下显示分段 */
	const onPointerDown = useCallback(
		(event: ReactPointerEvent<HTMLDivElement>) => {
			const rect = event.currentTarget.getBoundingClientRect();
			setActiveKind(findSegmentAt(segments, event.clientX, rect));
		},
		[segments],
	);
	/** 移出收起（触屏忽略） */
	const onPointerLeave = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
		if (event.pointerType !== 'touch') {
			setActiveKind(null);
		}
	}, []);
	/** 聚焦显示首个可见分段 */
	const onFocus = useCallback(() => {
		if (activeKind === null && visibleSegments[0]) {
			setActiveKind(visibleSegments[0].kind);
		}
	}, [activeKind, visibleSegments]);
	/** 键盘切换分段 */
	const onKeyDown = useCallback(
		(event: ReactKeyboardEvent<HTMLDivElement>) => {
			if (visibleSegments.length === 0) {
				return;
			}
			const currentIndex = visibleSegments.findIndex((segment) => segment.kind === activeKind);
			let nextIndex = currentIndex;
			if (event.key === 'ArrowRight') {
				nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % visibleSegments.length;
			} else if (event.key === 'ArrowLeft') {
				nextIndex =
					currentIndex < 0
						? visibleSegments.length - 1
						: (currentIndex - 1 + visibleSegments.length) % visibleSegments.length;
			} else if (event.key === 'Home') {
				nextIndex = 0;
			} else if (event.key === 'End') {
				nextIndex = visibleSegments.length - 1;
			} else if (event.key === 'Escape') {
				event.preventDefault();
				updateActive(null);
				return;
			} else {
				return;
			}
			event.preventDefault();
			const nextSegment = visibleSegments[nextIndex];
			if (nextSegment) {
				updateActive(nextSegment.kind);
			}
		},
		[activeKind, updateActive, visibleSegments],
	);
	/** 失焦收起 */
	const onBlur = useCallback(() => {
		updateActive(null);
	}, [updateActive]);
	return {
		barRef,
		activeKind,
		activeSegment,
		handlers: { onPointerMove, onPointerDown, onPointerLeave, onFocus, onBlur, onKeyDown },
	};
}
