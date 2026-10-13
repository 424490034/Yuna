import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

/** 时间轴单个条目：index 为 displayMessages 中的用户消息下标 */
export type TurnTimelineTurn = {
	index: number;
	content: string;
};

type TurnTimelineProps = {
	/** 全部用户轮次（按消息顺序） */
	turns: TurnTimelineTurn[];
	/** 当前视口所在的用户消息下标（高亮来源，随右侧滚动自动切换） */
	activeIndex: number | null;
	/** 点击圆点：右侧定位到对应用户轮 */
	onSelect: (messageIndex: number) => void;
};

/** 一屏固定可见的圆点数量，超出时竖条内部滚动 */
const VISIBLE_DOT_COUNT = 15;
/** 展示门槛：用户轮次超过该数量才显示时间轴，轮次太少时展示反而破坏视觉 */
export const TURN_TIMELINE_MIN_TURNS = 5;
/** 槽位高度下限：仅在竖条极矮（不足 15 槽）时兜底，避免圆点难以点击 */
const MIN_SLOT_PX = 14;
/** 气泡顶边距：定位换算时给气泡留出的最小上下边距 */
const TIP_EDGE_INSET_PX = 14;

/** 竖向圆点时间轴：左侧一屏固定 15 个圆点，点击定位、hover 预览用户发言、高亮随滚动切换 */
function TurnTimelineImpl({ turns, activeIndex, onSelect }: TurnTimelineProps) {
	/** 竖条容器 ref：测量可用高度换算圆点槽位 */
	const railRef = useRef<HTMLDivElement | null>(null);
	/** 滚动容器 ref：滚动定位与读取滚动偏移 */
	const scrollRef = useRef<HTMLDivElement | null>(null);
	/** 竖条内容区高度（ResizeObserver 测量） */
	const [railHeight, setRailHeight] = useState(0);
	/** 竖条滚动偏移：气泡定位随内部滚动同步 */
	const [scrollTopPx, setScrollTopPx] = useState(0);
	/** 当前 hover 的圆点序号（turns 数组下标） */
	const [hoveredPosition, setHoveredPosition] = useState<number | null>(null);

	// 测量竖条高度：槽位高度按实测值换算，保证一屏恰好容纳 15 个圆点
	useEffect(() => {
		const rail = railRef.current;
		if (!rail) {
			return;
		}
		const observer = new ResizeObserver((entries) => {
			const height = entries[0]?.contentRect.height ?? 0;
			setRailHeight((prev) => (Math.abs(prev - height) < 0.5 ? prev : height));
		});
		observer.observe(rail);
		return () => observer.disconnect();
	}, []);

	// 圆点槽位高度：竖条高度 / 15，保证任何高度下一屏恰好可见 15 个圆点
	const slotPx = useMemo(() => {
		if (railHeight <= 0) {
			return 20;
		}
		return Math.max(MIN_SLOT_PX, Math.floor(railHeight / VISIBLE_DOT_COUNT));
	}, [railHeight]);

	// 高亮圆点变化时将其滚入竖条可视区（手动计算，避免 scrollIntoView 牵连外层聊天容器）
	useEffect(() => {
		if (activeIndex == null) {
			return;
		}
		const scroll = scrollRef.current;
		if (!scroll) {
			return;
		}
		const slot = scroll.querySelector<HTMLElement>(
			`.ref-turn-timeline-slot[data-msg-index="${activeIndex}"]`
		);
		if (!slot) {
			return;
		}
		const scrollRect = scroll.getBoundingClientRect();
		const slotRect = slot.getBoundingClientRect();
		// 圆点在可视区上方时上移、下方时下移，已在可视区内则不动
		if (slotRect.top < scrollRect.top) {
			scroll.scrollTop -= scrollRect.top - slotRect.top + 8;
		} else if (slotRect.bottom > scrollRect.bottom) {
			scroll.scrollTop += slotRect.bottom - scrollRect.bottom + 8;
		}
	}, [activeIndex]);

	// 竖条内部滚动：仅 hover 期间同步偏移量（气泡在场才需要跟随，避免滚动全程重渲染）
	const onRailScroll = useCallback(() => {
		if (hoveredPosition == null) {
			return;
		}
		setScrollTopPx(scrollRef.current?.scrollTop ?? 0);
	}, [hoveredPosition]);

	// 圆点 hover 进入：记录序号并读取当前滚动偏移，供气泡定位换算
	const onSlotMouseEnter = useCallback((position: number) => {
		setScrollTopPx(scrollRef.current?.scrollTop ?? 0);
		setHoveredPosition(position);
	}, []);

	// 鼠标离开竖条：收起气泡
	const onRailMouseLeave = useCallback(() => {
		setHoveredPosition(null);
	}, []);

	// hover 气泡定位：居中偏移 + 槽位序号 × 槽高 − 滚动偏移 + 半槽高，并夹在竖条范围内
	const hoveredTip = useMemo(() => {
		if (hoveredPosition == null || slotPx <= 0) {
			return null;
		}
		const turn = turns[hoveredPosition];
		if (!turn) {
			return null;
		}
		// 列表不足一屏时被 margin:auto 垂直居中，需补上居中偏移；可滚动时偏移为 0
		const listHeight = turns.length * slotPx;
		const listOffset = Math.max(0, (railHeight - listHeight) / 2);
		const rawTop = listOffset + hoveredPosition * slotPx - scrollTopPx + slotPx / 2;
		const minTop = TIP_EDGE_INSET_PX;
		const maxTop = Math.max(minTop, railHeight - TIP_EDGE_INSET_PX);
		return {
			turn,
			top: Math.min(maxTop, Math.max(minTop, rawTop)),
		};
	}, [hoveredPosition, turns, slotPx, scrollTopPx, railHeight]);

	// 轮次未超过门槛（或无轮次）时不渲染，不占布局空间
	if (turns.length <= TURN_TIMELINE_MIN_TURNS) {
		return null;
	}

	return (
		<div className="ref-turn-timeline" ref={railRef} onMouseLeave={onRailMouseLeave}>
			<div className="ref-turn-timeline-scroll" ref={scrollRef} onScroll={onRailScroll}>
				<div className="ref-turn-timeline-list">
					{turns.map((turn, position) => {
						const isActive = turn.index === activeIndex;
						return (
							<div
								key={turn.index}
								className="ref-turn-timeline-slot"
								style={{ height: `${slotPx}px` }}
								data-msg-index={turn.index}
								onMouseEnter={() => onSlotMouseEnter(position)}
							>
								<button
									type="button"
									className={`ref-turn-timeline-dot${isActive ? ' is-active' : ''}`}
									onClick={() => onSelect(turn.index)}
									aria-label={turn.content.trim().slice(0, 60) || `对话 ${position + 1}`}
								>
									<span className="ref-turn-timeline-dot-core" aria-hidden />
								</button>
							</div>
						);
					})}
				</div>
			</div>
			{/* hover 气泡挂在滚动容器外：避免溢出产生横向滚动，展示该轮用户发言（最多 6 行） */}
			{hoveredTip ? (
				<div className="ref-turn-timeline-tip" style={{ top: `${hoveredTip.top}px` }} aria-hidden>
					<span className="ref-turn-timeline-tip-text">{hoveredTip.turn.content.trim() || '…'}</span>
				</div>
			) : null}
		</div>
	);
}

export const TurnTimeline = memo(TurnTimelineImpl);
