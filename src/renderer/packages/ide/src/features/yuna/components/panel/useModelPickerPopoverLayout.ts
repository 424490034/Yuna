// info 模型浮层挂载与定位：解析锚点所在的 yuna 作用域，并按容器可见区域收敛
import { useCallback, useLayoutEffect, useState, type RefObject } from 'react';
import { getYunaPopupContainer } from '../../utils/yunaPopupContainer';
import {
	computeModelPickerPanelLayout,
	resolvePopoverBounds,
	type ModelPickerPanelLayout,
} from './modelPickerPopoverLayout';

// info 入参：展开状态与锚点引用
export interface UseModelPickerPopoverLayoutParams {
	// info 是否展开
	open: boolean;
	// info 模型胶囊锚点
	anchorRef: RefObject<HTMLElement | null>;
}

// info 返回值：portal 容器与定位结果
export interface ModelPickerPopoverLayoutState {
	// info 浮层挂载容器（锚点最近的 yuna 作用域）
	container: HTMLElement | null;
	// info 浮层定位结果（未展开时为空）
	layout: ModelPickerPanelLayout | null;
}

// info 模型浮层定位 hook
export function useModelPickerPopoverLayout({
	open,
	anchorRef,
}: UseModelPickerPopoverLayoutParams): ModelPickerPopoverLayoutState {
	const [container, setContainer] = useState<HTMLElement | null>(null);
	const [layout, setLayout] = useState<ModelPickerPanelLayout | null>(null);

	// info 打开时解析锚点所在的 yuna 作用域；关闭时清空挂载点与定位
	useLayoutEffect(() => {
		if (!open) {
			setContainer(null);
			setLayout(null);
			return;
		}
		setContainer(getYunaPopupContainer(anchorRef.current));
	}, [open, anchorRef]);

	// info 重算浮层位置：按锚点与裁切祖先的实际可见区域收敛
	const updateLayout = useCallback(() => {
		const anchor = anchorRef.current;
		if (!anchor) {
			return;
		}
		setLayout(computeModelPickerPanelLayout(anchor, resolvePopoverBounds(anchor)));
	}, [anchorRef]);

	// info 打开期间跟随窗口尺寸与滚动重算位置
	useLayoutEffect(() => {
		if (!open || !container) {
			return;
		}
		updateLayout();
		const frame = requestAnimationFrame(updateLayout);
		window.addEventListener('resize', updateLayout);
		window.addEventListener('scroll', updateLayout, true);
		return () => {
			cancelAnimationFrame(frame);
			window.removeEventListener('resize', updateLayout);
			window.removeEventListener('scroll', updateLayout, true);
		};
	}, [open, container, updateLayout]);

	return { container, layout };
}
