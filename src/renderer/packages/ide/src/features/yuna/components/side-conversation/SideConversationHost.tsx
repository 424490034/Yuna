/**
 * 侧边对话宿主容器
 *
 * 按 variant 渲染两种形态：
 * - agent：右侧三栏分栏列（可拖拽调宽 380–480px），进入 180ms / 退出 140ms；
 * - editor：绝对定位覆盖层（覆盖编辑器/终端/资源管理器区域），滑入 300ms / 滑出 225ms。
 * 仅 transform/opacity 动效；prefers-reduced-motion 时降级为纯淡入淡出。
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

/** 展示形态：agent 分栏 / editor 覆盖层 */
export type SideConversationVariant = 'agent' | 'editor';

/** agent 分栏宽度边界（设计规格 380–480px） */
export const SIDE_HOST_MIN_WIDTH = 380;
export const SIDE_HOST_MAX_WIDTH = 480;

/** agent 分栏进入/退出时长（与 index.css 动效一致） */
const AGENT_ENTER_MS = 180;
const AGENT_EXIT_MS = 140;
/** editor 覆盖层进入/退出时长 */
const EDITOR_ENTER_MS = 300;
const EDITOR_EXIT_MS = 225;

export interface SideConversationHostProps {
	/** 展示形态 */
	variant: SideConversationVariant;
	/** 是否展开（控制进入/退出动效与挂载） */
	open: boolean;
	/** agent 变体：受控分栏宽度（px） */
	width?: number;
	/** agent 变体：拖拽调宽回调（已夹取到 380–480） */
	onWidthResize?: (width: number) => void;
	/** Tab 条 + 面板内容 */
	children: ReactNode;
}

/**
 * 开合挂载状态（退出动画期间保持挂载）
 * @param open 是否展开
 * @param exitMs 退出动画时长
 */
function useSideMountAnimation(open: boolean, exitMs: number): { mounted: boolean; closing: boolean } {
	/** 是否仍挂载（退出动画期间保持） */
	const [mounted, setMounted] = useState(open);
	/** 是否处于退出动画 */
	const [closing, setClosing] = useState(false);
	/** 退出定时器 */
	const exitTimerRef = useRef<number | null>(null);

	useEffect(() => {
		if (open) {
			if (exitTimerRef.current != null) {
				window.clearTimeout(exitTimerRef.current);
				exitTimerRef.current = null;
			}
			setMounted(true);
			setClosing(false);
			return;
		}
		if (!mounted) {
			return;
		}
		setClosing(true);
		exitTimerRef.current = window.setTimeout(() => {
			setMounted(false);
			setClosing(false);
			exitTimerRef.current = null;
		}, exitMs);
		return () => {
			if (exitTimerRef.current != null) {
				window.clearTimeout(exitTimerRef.current);
				exitTimerRef.current = null;
			}
		};
	}, [open, exitMs, mounted]);

	return { mounted, closing };
}

/**
 * 侧边对话宿主容器
 * @param props 宿主属性
 */
export function SideConversationHost(props: SideConversationHostProps): ReactNode {
	const { variant, open, width = 420, onWidthResize, children } = props;
	/** agent 分栏开合挂载态 */
	const agentMount = useSideMountAnimation(variant === 'agent' && open, AGENT_EXIT_MS);
	/** editor 覆盖层开合挂载态 */
	const editorMount = useSideMountAnimation(variant === 'editor' && open, EDITOR_EXIT_MS);
	/** 分栏根节点引用（拖拽调宽用） */
	const columnRef = useRef<HTMLElement | null>(null);
	/** 是否正在拖拽调宽 */
	const draggingRef = useRef(false);

	/**
	 * 拖拽调宽：左缘向左拖拽增大宽度，夹取到 380–480
	 * @param event 指针按下事件
	 */
	const handleResizeStart = useCallback(
		(event: React.PointerEvent<HTMLDivElement>): void => {
			if (variant !== 'agent') {
				return;
			}
			event.preventDefault();
			draggingRef.current = true;
			const bounds = columnRef.current?.getBoundingClientRect();
			if (!bounds) {
				return;
			}
			// info 拖拽过程中取「右缘 - 指针 x」即目标宽度，指针捕获后统一在 pointermove 夹取
			const startX = event.clientX;
			const startWidth = bounds.width;
			const onMove = (moveEvent: PointerEvent): void => {
				if (!draggingRef.current) {
					return;
				}
				const next = startWidth + (startX - moveEvent.clientX);
				const clamped = Math.min(SIDE_HOST_MAX_WIDTH, Math.max(SIDE_HOST_MIN_WIDTH, next));
				onWidthResize?.(clamped);
			};
			const onUp = (): void => {
				draggingRef.current = false;
				window.removeEventListener('pointermove', onMove);
				window.removeEventListener('pointerup', onUp);
			};
			window.addEventListener('pointermove', onMove);
			window.addEventListener('pointerup', onUp);
		},
		[variant, onWidthResize]
	);

	if (variant === 'agent') {
		if (!agentMount.mounted) {
			return null;
		}
		return (
			<aside
				ref={columnRef}
				className={[
					'ref-side-conversation-column',
					open ? 'is-open' : '',
					agentMount.closing ? 'is-closing' : '',
				]
					.filter(Boolean)
					.join(' ')}
				style={{ width }}
			>
				<div
					className="ref-side-conversation-resizer"
					onPointerDown={handleResizeStart}
					role="separator"
					aria-orientation="vertical"
				/>
				{children}
			</aside>
		);
	}

	if (!editorMount.mounted) {
		return null;
	}
	return (
		<div
			className={[
				'ref-side-conversation-overlay',
				open ? 'is-open' : '',
				editorMount.closing ? 'is-closing' : '',
			]
				.filter(Boolean)
				.join(' ')}
		>
			{children}
		</div>
	);
}

/** 退出时长常量（Tabs/Panel 内容 fade 用） */
export { AGENT_ENTER_MS as SIDE_AGENT_ENTER_MS, EDITOR_ENTER_MS as SIDE_EDITOR_ENTER_MS };
