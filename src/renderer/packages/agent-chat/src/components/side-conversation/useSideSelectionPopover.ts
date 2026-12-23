/**
 * 主对话正文选区监听：mouseup 判定非空选区并解析所在消息 id，
 * selectionchange / 滚动 / 卸载时收敛浮层状态。
 */
import { useCallback, useEffect, useRef, useState } from 'react';

/** 浮层状态 */
export interface SideSelectionPopoverState {
	/** 选区矩形（视口坐标） */
	anchorRect: { left: number; top: number; right: number; bottom: number } | null;
	/** 选中文本 */
	selectedText: string;
	/** 选区所在消息落库 id（无法解析时为 null） */
	anchorMessageId: string | null;
}

/** 选区监听返回 */
export interface SideSelectionPopoverBinding {
	/** 浮层当前状态（null = 未展示） */
	popover: SideSelectionPopoverState | null;
	/** 关闭并清空选中态 */
	close: () => void;
}

/**
 * useSideSelectionPopover：在指定滚动容器内监听文本选区
 * @param viewportRef 消息滚动容器引用（选区必须落在其中才触发）
 */
export function useSideSelectionPopover(
	viewportRef: React.RefObject<HTMLElement | null>
): SideSelectionPopoverBinding {
	/** 浮层状态 */
	const [popover, setPopover] = useState<SideSelectionPopoverState | null>(null);
	/** 防抖收敛标记（滚动/选中变化时不清刚设置的浮层） */
	const suppressUntilRef = useRef(0);
	/** 选区收敛定时器句柄（卸载/重触发时清理，避免卸载后 setState） */
	const settleTimerRef = useRef<number | null>(null);

	/**
	 * 关闭浮层并清掉真实 DOM 选区（避免残留高亮与旧态复现）
	 */
	const close = useCallback((): void => {
		suppressUntilRef.current = Date.now() + 150;
		setPopover(null);
		const selection = window.getSelection();
		if (selection && selection.rangeCount > 0) {
			selection.removeAllRanges();
		}
	}, []);

	// info mouseup 时解析选区：必须非空、落在视口容器内，且能取到选区矩形
	useEffect(() => {
		const handleMouseUp = (): void => {
			if (Date.now() < suppressUntilRef.current) {
				return;
			}
			const viewport = viewportRef.current;
			if (!viewport) {
				return;
			}
			// info 收敛延迟到下一帧，保证双击/拖拽选区的最终状态稳定；重复 mouseup 先清旧定时器
			if (settleTimerRef.current != null) {
				window.clearTimeout(settleTimerRef.current);
			}
			settleTimerRef.current = window.setTimeout(() => {
				if (Date.now() < suppressUntilRef.current) {
					return;
				}
				const selection = window.getSelection();
				const text = selection?.toString() ?? '';
				if (!selection || selection.isCollapsed || !text.trim() || selection.rangeCount === 0) {
					return;
				}
				const range = selection.getRangeAt(0);
				// info 选区必须起止都在视口容器内，外部（输入区等）选区不触发
				if (!viewport.contains(range.commonAncestorContainer)) {
					return;
				}
				const rect = range.getBoundingClientRect();
				if (rect.width === 0 && rect.height === 0) {
					return;
				}
				// info 沿祖先链找消息行 data-row-id（形如 row-<renderKey>-msg-<id>）解析消息 id
				let node: Node | null = range.commonAncestorContainer;
				if (node.nodeType === Node.TEXT_NODE) {
					node = node.parentElement;
				}
				let messageId: string | null = null;
				let element = node instanceof Element ? node : null;
				while (element && element !== viewport) {
					const rowId = element.getAttribute('data-row-id');
					if (rowId) {
						const match = /-msg-(.+)$/.exec(rowId);
						messageId = match ? match[1] ?? null : null;
						break;
					}
					element = element.parentElement;
				}
				setPopover({
					anchorRect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
					selectedText: text,
					anchorMessageId: messageId,
				});
			}, 0);
		};
		window.addEventListener('mouseup', handleMouseUp);
		return () => {
			window.removeEventListener('mouseup', handleMouseUp);
			// info 卸载时清理未触发的收敛定时器，避免卸载后 setState
			if (settleTimerRef.current != null) {
				window.clearTimeout(settleTimerRef.current);
				settleTimerRef.current = null;
			}
		};
	}, [viewportRef]);

	// info 滚动时浮层位置不再贴合选区，直接收敛
	useEffect(() => {
		const viewport = viewportRef.current;
		if (!viewport) {
			return undefined;
		}
		const handleScroll = (): void => {
			setPopover((prev) => (prev ? null : prev));
		};
		viewport.addEventListener('scroll', handleScroll, { passive: true });
		return () => {
			viewport.removeEventListener('scroll', handleScroll);
		};
	}, [viewportRef]);

	return { popover, close };
}
