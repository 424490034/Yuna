import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { getYunaPopupContainer } from './yunaPopupContainer';

// 作用域 portal 入参
export interface YunaScopedPortalProps {
	// 需要渲染到 yuna 作用域内的弹层内容
	children: ReactNode;
}

// 无触发节点的弹层挂载器：以内联锚点定位最近的 yuna 作用域，找不到时回退 body
export function YunaScopedPortal({ children }: YunaScopedPortalProps) {
	const anchorRef = useRef<HTMLSpanElement>(null);
	const [container, setContainer] = useState<HTMLElement | null>(null);

	// 锚点提交后解析挂载容器，保持与面板 DOM 位置一致
	useLayoutEffect(() => {
		setContainer(getYunaPopupContainer(anchorRef.current));
	}, []);

	return (
		<>
			{/* 隐藏锚点：只用于定位，不参与布局与无障碍树 */}
			<span ref={anchorRef} hidden aria-hidden />
			{container ? createPortal(children, container) : null}
		</>
	);
}
