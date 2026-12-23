/**
 * ExplorerScrollbar — 资源管理器 overlay 滚动条（原生滚动条隐藏，本组件覆盖渲染）：
 * 滑块位置/高度由滚动容器的 scrollTop/scrollHeight/clientHeight 派生，滚动/悬停时显现、静置淡出，
 * 支持拖动滑块滚动，观感同 monaco-scrollable-element。
 */

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import styled from 'styled-components';

/** 滚动条宽度（VS Code 默认 14px） */
const SCROLLBAR_WIDTH = 14;
/** 滑块最小高度 */
const MIN_SLIDER_HEIGHT = 20;
/** 静置淡出延迟（VS Code 800ms） */
const FADE_DELAY = 800;

/** 滚动条轨道（overlay 覆盖在滚动容器右缘） */
const Track = styled.div<{ $visible: boolean }>`
	position: absolute;
	top: 0;
	right: 0;
	width: ${SCROLLBAR_WIDTH}px;
	height: 100%;
	z-index: 11;
	opacity: ${(p) => (p.$visible ? 1 : 0)};
	pointer-events: ${(p) => (p.$visible ? 'auto' : 'none')};
	transition: opacity 100ms linear;
`;

/** 滑块（受控位置/高度，拖动时 active 加深） */
const Slider = styled.div<{ $active: boolean }>`
	position: absolute;
	right: 0;
	width: ${SCROLLBAR_WIDTH}px;
	background: ${(p) => (p.$active ? 'var(--scrollbar-slider-active)' : 'var(--scrollbar-slider)')};
	&:hover {
		background: var(--scrollbar-slider-hover);
	}
`;

/** 内部度量（滑块 top/height 与可见性） */
type Metrics = { visible: boolean; top: number; height: number };

/**
 * overlay 滚动条。
 * @param p scrollRef 滚动容器引用
 */
export function ExplorerScrollbar({ scrollRef }: { scrollRef: RefObject<HTMLElement | null> }) {
	/** 度量状态 */
	const [metrics, setMetrics] = useState<Metrics>({ visible: false, top: 0, height: 0 });
	/** 拖动中 */
	const [dragging, setDragging] = useState(false);
	/** 拖动标志（供计时器回调读取，避免闭包过期） */
	const draggingRef = useRef(false);
	/** 拖动起始（指针 y + 容器 scrollTop） */
	const dragStartRef = useRef({ y: 0, scrollTop: 0 });
	/** 淡出计时器 */
	const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	/** 重算滑块位置/高度 */
	const recompute = useCallback(() => {
		const el = scrollRef.current;
		if (!el) {
			return;
		}
		const { scrollTop, scrollHeight, clientHeight } = el;
		const overflow = scrollHeight - clientHeight;
		if (overflow <= 1 || clientHeight <= 0) {
			setMetrics((m) => (m.visible ? { visible: false, top: 0, height: 0 } : m));
			return;
		}
		const height = Math.max(MIN_SLIDER_HEIGHT, (clientHeight / scrollHeight) * clientHeight);
		const top = (scrollTop / overflow) * (clientHeight - height);
		setMetrics({ visible: true, top, height });
	}, [scrollRef]);

	/** 显现并重置淡出计时 */
	const reveal = useCallback(() => {
		recompute();
		if (hideTimerRef.current) {
			clearTimeout(hideTimerRef.current);
		}
		hideTimerRef.current = setTimeout(() => {
			if (!draggingRef.current) {
				setMetrics((m) => ({ ...m, visible: false }));
			}
		}, FADE_DELAY);
	}, [recompute]);

	// 监听滚动/尺寸/内容变化 + 容器悬停显现
	useEffect(() => {
		const el = scrollRef.current;
		if (!el) {
			return undefined;
		}
		/** 滚动回调 */
		const onScroll = () => reveal();
		el.addEventListener('scroll', onScroll, { passive: true });
		el.addEventListener('mouseenter', onScroll);
		/** 尺寸观察（行数/容器高度变化时重算） */
		const resizeObserver = new ResizeObserver(() => reveal());
		resizeObserver.observe(el);
		/** 内容观察（虚拟行增删时重算） */
		const mutationObserver = new MutationObserver(() => reveal());
		mutationObserver.observe(el, { childList: true, subtree: true });
		recompute();
		return () => {
			el.removeEventListener('scroll', onScroll);
			el.removeEventListener('mouseenter', onScroll);
			resizeObserver.disconnect();
			mutationObserver.disconnect();
			if (hideTimerRef.current) {
				clearTimeout(hideTimerRef.current);
			}
		};
	}, [scrollRef, reveal, recompute]);

	/** 按下滑块开始拖动 */
	const onSliderPointerDown = useCallback(
		(e: ReactPointerEvent<HTMLDivElement>) => {
			e.preventDefault();
			e.stopPropagation();
			draggingRef.current = true;
			setDragging(true);
			dragStartRef.current = { y: e.clientY, scrollTop: scrollRef.current?.scrollTop ?? 0 };
			e.currentTarget.setPointerCapture(e.pointerId);
		},
		[scrollRef],
	);

	/** 拖动滑块滚动容器 */
	const onSliderPointerMove = useCallback(
		(e: ReactPointerEvent<HTMLDivElement>) => {
			if (!draggingRef.current) {
				return;
			}
			const el = scrollRef.current;
			if (!el) {
				return;
			}
			const { scrollHeight, clientHeight } = el;
			const height = Math.max(MIN_SLIDER_HEIGHT, (clientHeight / scrollHeight) * clientHeight);
			const trackRange = clientHeight - height;
			if (trackRange <= 0) {
				return;
			}
			const scrollDelta = ((e.clientY - dragStartRef.current.y) / trackRange) * (scrollHeight - clientHeight);
			el.scrollTop = dragStartRef.current.scrollTop + scrollDelta;
		},
		[scrollRef],
	);

	/** 结束拖动 */
	const onSliderPointerUp = useCallback(
		(e: ReactPointerEvent<HTMLDivElement>) => {
			draggingRef.current = false;
			setDragging(false);
			e.currentTarget.releasePointerCapture(e.pointerId);
			reveal();
		},
		[reveal],
	);

	return (
		<Track $visible={metrics.visible} className="monaco-scrollbar">
			<Slider
				$active={dragging}
				className="monaco-scrollbar-slider"
				style={{ top: metrics.top, height: metrics.height }}
				onPointerDown={onSliderPointerDown}
				onPointerMove={onSliderPointerMove}
				onPointerUp={onSliderPointerUp}
			/>
		</Track>
	);
}
