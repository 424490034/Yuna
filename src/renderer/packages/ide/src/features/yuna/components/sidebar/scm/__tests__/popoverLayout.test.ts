import {
	computePopoverLayout,
	computeSubmenuLayout,
} from '../../../../../../../../agent-chat/src/components/sidebar/scm/popoverLayout';

describe('SCM 浮动卡片视口布局', () => {
	it('主菜单贴近视口底部时上移并限制可用高度', () => {
		const layout = computePopoverLayout({
			x: 100,
			y: 780,
			width: 220,
			contentHeight: 300,
			viewport: { width: 1200, height: 800 },
		});

		expect(layout.top).toBe(492);
		expect(layout.maxHeight).toBe(300);
		expect(layout.top + Math.min(300, layout.maxHeight)).toBeLessThanOrEqual(792);
	});

	it('主菜单内容超过视口高度时贴顶并在视口内滚动', () => {
		const layout = computePopoverLayout({
			x: 10,
			y: 500,
			width: 220,
			contentHeight: 2000,
			viewport: { width: 1200, height: 800 },
		});

		expect(layout.top).toBe(8);
		expect(layout.maxHeight).toBe(784);
	});

	it('二级菜单右侧放不下时翻转到左侧', () => {
		const layout = computeSubmenuLayout({
			anchor: { left: 1000, top: 200, right: 1160, bottom: 226 },
			width: 220,
			contentHeight: 160,
			viewport: { width: 1200, height: 800 },
		});

		expect(layout.left).toBe(778);
	});

	it('二级菜单内容超高时上移，底部不越过视口', () => {
		const layout = computeSubmenuLayout({
			anchor: { left: 300, top: 760, right: 460, bottom: 786 },
			width: 220,
			contentHeight: 420,
			viewport: { width: 1200, height: 800 },
		});

		expect(layout.top).toBe(372);
		expect(layout.maxHeight).toBe(420);
		expect(layout.top + layout.maxHeight).toBe(792);
	});

	it('二级菜单在安全边距内钳制左右位置', () => {
		const layout = computeSubmenuLayout({
			anchor: { left: 4, top: 100, right: 120, bottom: 126 },
			width: 220,
			contentHeight: 80,
			viewport: { width: 300, height: 800 },
		});

		expect(layout.left).toBe(8);
		expect(layout.top).toBe(96);
	});
});
