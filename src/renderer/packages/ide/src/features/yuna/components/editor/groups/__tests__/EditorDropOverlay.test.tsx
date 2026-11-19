import { render } from '@testing-library/react';
import { EditorDropOverlay } from '../EditorDropOverlay';

describe('EditorDropOverlay', () => {
	it('region=null 时不渲染', () => {
		const { container } = render(<EditorDropOverlay region={null} />);
		expect(container.querySelector('.ref-editor-drop-overlay-root')).toBeNull();
	});

	it('up/down 区块渲染对应半区几何', () => {
		const { container, rerender } = render(<EditorDropOverlay region="up" />);
		let block = container.querySelector('.ref-editor-drop-overlay') as HTMLElement;
		expect(block.style.top).toBe('0px');
		expect(block.style.height).toBe('50%');
		rerender(<EditorDropOverlay region="down" />);
		block = container.querySelector('.ref-editor-drop-overlay') as HTMLElement;
		expect(block.style.top).toBe('50%');
	});

	it('left/right 区块渲染左右半区几何', () => {
		const { container, rerender } = render(<EditorDropOverlay region="left" />);
		let block = container.querySelector('.ref-editor-drop-overlay') as HTMLElement;
		expect(block.style.left).toBe('0px');
		expect(block.style.width).toBe('50%');
		rerender(<EditorDropOverlay region="right" />);
		block = container.querySelector('.ref-editor-drop-overlay') as HTMLElement;
		expect(block.style.left).toBe('50%');
	});

	it('center 区块渲染全区；mergeOnly 标记合并语义类', () => {
		const { container } = render(<EditorDropOverlay region="center" mergeOnly />);
		const block = container.querySelector('.ref-editor-drop-overlay') as HTMLElement;
		expect(block.style.width).toBe('100%');
		expect(block.className).toContain('is-merge');
		expect(block.getAttribute('data-region')).toBe('center');
	});

	it('offsetTop 写入根容器（标签条高度扣除）', () => {
		const { container } = render(<EditorDropOverlay region="center" offsetTop={35} />);
		const root = container.querySelector('.ref-editor-drop-overlay-root') as HTMLElement;
		expect(root.style.top).toBe('35px');
	});
});
