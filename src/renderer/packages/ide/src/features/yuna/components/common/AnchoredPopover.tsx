import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
	type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import {
	computeClampedPopoverLayout,
	type ClampedPopoverLayout,
} from '../../../../../../agent-chat/src/utils/anchorPopoverLayout';

type AnchoredPopoverProps = {
	/** 锚点元素（触发按钮的包裹容器），弹层贴其边缘展开并钳制在视口内 */
	anchorEl: HTMLElement | null;
	/** 请求关闭（点击弹层与锚点之外 / Escape） */
	onClose: () => void;
	/** 弹层视觉类名（沿用原 absolute 弹层样式，定位由本组件接管） */
	className?: string;
	/** 首帧估算宽度，挂载后按实际尺寸重算 */
	estimatedWidth?: number;
	/** 首帧估算高度，挂载后按实际尺寸重算 */
	estimatedHeight?: number;
	children: ReactNode;
};

/**
 * 通用锚定弹层：portal 到 body 并以 fixed 定位渲染，经 computeClampedPopoverLayout
 * 钳制在视口内（右侧贴边内收、下方空间不足自动上翻、超高内容滚动）。
 * 供浏览器 capture dock 等被 overflow 裁剪、无法用 absolute 弹层的容器复用。
 */
export function AnchoredPopover({
	anchorEl,
	onClose,
	className,
	estimatedWidth = 240,
	estimatedHeight = 200,
	children,
}: AnchoredPopoverProps) {
	const menuRef = useRef<HTMLDivElement>(null);
	const [layout, setLayout] = useState<ClampedPopoverLayout | null>(null);

	// 按锚点矩形 + 弹层实际尺寸计算视口内布局
	const computeLayout = useCallback(() => {
		if (!anchorEl || typeof window === 'undefined') {
			return;
		}
		const menu = menuRef.current;
		const rect = anchorEl.getBoundingClientRect();
		const menuWidth = menu ? menu.offsetWidth : estimatedWidth;
		const contentHeight = menu ? menu.scrollHeight : estimatedHeight;
		setLayout(
			computeClampedPopoverLayout(rect, {
				viewportWidth: window.innerWidth,
				viewportHeight: window.innerHeight,
				menuWidth,
				contentHeight,
			}),
		);
	}, [anchorEl, estimatedWidth, estimatedHeight]);

	useLayoutEffect(() => {
		if (!anchorEl) {
			return;
		}
		computeLayout();
		// 次帧再算一次：等 portal 内容完成布局后按真实尺寸收敛
		const frame = requestAnimationFrame(() => computeLayout());
		const menu = menuRef.current;
		const observer =
			menu && typeof ResizeObserver !== 'undefined'
				? new ResizeObserver(() => computeLayout())
				: null;
		if (menu && observer) {
			observer.observe(menu);
		}
		const onWin = () => computeLayout();
		window.addEventListener('resize', onWin);
		window.addEventListener('scroll', onWin, true);
		return () => {
			cancelAnimationFrame(frame);
			observer?.disconnect();
			window.removeEventListener('resize', onWin);
			window.removeEventListener('scroll', onWin, true);
		};
	}, [anchorEl, computeLayout]);

	useEffect(() => {
		if (!anchorEl) {
			return;
		}
		const onDocMouseDown = (event: MouseEvent) => {
			const target = event.target as Node;
			if (menuRef.current?.contains(target) || anchorEl.contains(target)) {
				return;
			}
			onClose();
		};
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				onClose();
			}
		};
		document.addEventListener('mousedown', onDocMouseDown);
		document.addEventListener('keydown', onKeyDown);
		return () => {
			document.removeEventListener('mousedown', onDocMouseDown);
			document.removeEventListener('keydown', onKeyDown);
		};
	}, [anchorEl, onClose]);

	if (!anchorEl) {
		return null;
	}

	return createPortal(
		<div
			ref={menuRef}
			className={className}
			role="menu"
			style={{
				position: 'fixed',
				left: layout?.left ?? -9999,
				top: layout && layout.placement === 'below' ? layout.top : 'auto',
				bottom:
					layout && layout.placement === 'above' ? layout.bottom : 'auto',
				right: 'auto',
				width: layout?.width,
				maxHeight: layout?.maxHeightPx,
				overflowY: 'auto',
				overflowX: 'hidden',
				zIndex: 30000,
			}}
		>
			{children}
		</div>,
		document.body,
	);
}
