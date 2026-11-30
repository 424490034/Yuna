/**
 * 主对话正文选区浮层：两项「发送到主对话」/「在侧边对话中提问」。
 * 固定定位贴近选区，点击外部 / Esc 关闭；portal 挂当前窗口容器。
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getYunaRootPopupContainer } from '../../utils/yunaPopupContainer';

/** 浮层文案（宿主经 i18n 注入，组件内不硬编码语言） */
export interface SideSelectionPopoverLabels {
	sendToMain: string;
	askInSide: string;
}

/** 浮层入口参数 */
export interface SideMessageSelectionPopoverProps {
	/** 选区矩形（视口坐标，fixed 定位基准） */
	anchorRect: { left: number; top: number; right: number; bottom: number } | null;
	/** 选中文本（空串不渲染） */
	selectedText: string;
	/** 选区所在消息的落库 id（缺失时为 null，宿主回退快照语义） */
	anchorMessageId: string | null;
	/** 浮层两项文案 */
	labels: SideSelectionPopoverLabels;
	/** 选中文本作为引用填入主对话输入框 */
	onAddToComposer: (selectedText: string, messageId: string | null) => void;
	/** 用选中文本在侧边对话提问 */
	onAskInSide: (selectedText: string, messageId: string | null) => void;
	/** 关闭浮层（宿主监听 selectionchange 已选中态失效时调用） */
	onClose: () => void;
}

/**
 * SideMessageSelectionPopover：正文选区动作浮层
 */
export function SideMessageSelectionPopover({
	anchorRect,
	selectedText,
	anchorMessageId,
	labels,
	onAddToComposer,
	onAskInSide,
	onClose,
}: SideMessageSelectionPopoverProps) {
	/** 浮层根节点引用（测高防溢出用） */
	const rootRef = useRef<HTMLDivElement | null>(null);
	/** 防溢出后的最终坐标（fixed 定位） */
	const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
	/** 当前窗口根容器（无则不渲染） */
	const [container, setContainer] = useState<HTMLElement | null>(null);

	// info portal 容器：挂当前窗口根，避免被其他窗口遮挡
	useEffect(() => {
		setContainer(getYunaRootPopupContainer());
	}, []);

	/**
	 * 计算贴近选区且不溢出视口的坐标：默认贴选区下方，空间不足时翻到上方并夹取边界
	 */
	const computePosition = useCallback(() => {
		if (!anchorRect) {
			setPosition(null);
			return;
		}
		const height = rootRef.current?.offsetHeight ?? 36;
		const width = rootRef.current?.offsetWidth ?? 180;
		const margin = 6;
		let top = anchorRect.bottom + margin;
		if (top + height > window.innerHeight - 8) {
			top = Math.max(anchorRect.top - height - margin, 8);
		}
		const left = Math.min(Math.max(anchorRect.left, 8), Math.max(window.innerWidth - width - 8, 8));
		setPosition({ left, top });
	}, [anchorRect]);

	// info 浮层挂载后测量尺寸再定位（两帧收敛，避免首帧高度 0）
	useLayoutEffect(() => {
		computePosition();
	}, [computePosition]);

	// info Esc 关闭浮层
	useEffect(() => {
		const handleKeyDown = (event: KeyboardEvent): void => {
			if (event.key === 'Escape') {
				onClose();
			}
		};
		window.addEventListener('keydown', handleKeyDown);
		return () => {
			window.removeEventListener('keydown', handleKeyDown);
		};
	}, [onClose]);

	// info 点击浮层外部关闭（选区内点击保留原生选中态）
	useEffect(() => {
		const handlePointerDown = (event: MouseEvent): void => {
			if (rootRef.current && event.target instanceof Node && !rootRef.current.contains(event.target)) {
				onClose();
			}
		};
		// info 用捕获阶段监听，避免消息行交互先吃掉事件
		window.addEventListener('mousedown', handlePointerDown, true);
		return () => {
			window.removeEventListener('mousedown', handlePointerDown, true);
		};
	}, [onClose]);

	if (!container || !anchorRect || !selectedText.trim() || !position) {
		return null;
	}

	return createPortal(
		<div
			ref={rootRef}
			className="ref-side-selection-popover"
			style={{ left: position.left, top: position.top }}
			role="menu"
		>
			<button
				type="button"
				className="ref-side-selection-popover__item"
				role="menuitem"
				onClick={() => onAddToComposer(selectedText, anchorMessageId)}
			>
				{labels.sendToMain}
			</button>
			<button
				type="button"
				className="ref-side-selection-popover__item"
				role="menuitem"
				onClick={() => onAskInSide(selectedText, anchorMessageId)}
			>
				{labels.askInSide}
			</button>
		</div>,
		container
	);
}
