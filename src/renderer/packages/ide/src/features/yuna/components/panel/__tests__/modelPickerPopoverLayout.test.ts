// info 模型浮层定位单测：验证按容器可见区域收敛，避免窗口被桌面裁切时向下发散
import {
	computeModelPickerPanelLayout,
	type PopoverBounds,
} from '../../../../../../../agent-chat/src/components/panel/modelPickerPopoverLayout';

// info 构造仅提供矩形测量的锚点桩
function createAnchor(rect: { top: number; bottom: number; left: number; right: number }): HTMLElement {
	return {
		getBoundingClientRect: () => ({
			...rect,
			x: rect.left,
			y: rect.top,
			width: rect.right - rect.left,
			height: rect.bottom - rect.top,
			toJSON: () => rect,
		}),
	} as unknown as HTMLElement;
}

describe('computeModelPickerPanelLayout', () => {
	it('下方空间不足时向上展开，高度不越过容器底边', () => {
		// info 复现抽屉场景：窗口可视底边 461，胶囊底部 427
		const anchor = createAnchor({ top: 399, bottom: 427, left: 1072, right: 1234 });
		const bounds: PopoverBounds = { top: 0, bottom: 461, left: 943, right: 1384 };
		const layout = computeModelPickerPanelLayout(anchor, bounds);

		expect(layout.placement).toBe('above');
		expect(layout.maxHeight).toBe(360);
		expect(layout.bottom).toBe(window.innerHeight - 399 + 6);
		// info 浮层顶部不越过容器上边界
		const top = window.innerHeight - layout.bottom! - layout.maxHeight;
		expect(top).toBeGreaterThanOrEqual(bounds.top);
	});

	it('下方空间充足时向下展开', () => {
		const anchor = createAnchor({ top: 100, bottom: 128, left: 200, right: 360 });
		const bounds: PopoverBounds = { top: 0, bottom: 768, left: 0, right: 1024 };
		const layout = computeModelPickerPanelLayout(anchor, bounds);

		expect(layout.placement).toBe('below');
		expect(layout.top).toBe(134);
		expect(layout.maxHeight).toBe(360);
	});

	it('横向按容器边界收敛，不超出右边界', () => {
		const anchor = createAnchor({ top: 100, bottom: 128, left: 960, right: 1120 });
		const bounds: PopoverBounds = { top: 0, bottom: 768, left: 0, right: 1024 };
		const layout = computeModelPickerPanelLayout(anchor, bounds);

		expect(layout.left + layout.width).toBeLessThanOrEqual(bounds.right);
	});

	it('两侧空间都很小时高度收敛为可用空间，避免溢出', () => {
		const anchor = createAnchor({ top: 10, bottom: 20, left: 40, right: 140 });
		const bounds: PopoverBounds = { top: 0, bottom: 40, left: 0, right: 240 };
		const layout = computeModelPickerPanelLayout(anchor, bounds);

		expect(layout.maxHeight).toBeLessThanOrEqual(14);
	});
});
