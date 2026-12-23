import { render, screen, fireEvent } from '@testing-library/react';
import { GridView } from '../GridView';
import { createGrid, addView } from '../../../../../../../../agent-chat/src/components/editor/grid/gridModel';

describe('GridView', () => {
	it('渲染单叶（renderLeaf 回调被调用）', () => {
		const root = createGrid('g1');
		render(<GridView root={root} maximizedId={null} renderLeaf={(leaf) => <div data-testid={`leaf-${leaf.id}`} />} onResize={() => undefined} />);
		expect(screen.getByTestId('leaf-g1')).toBeInTheDocument();
	});

	it('渲染嵌套分支全部叶（前序顺序）', () => {
		let root = addView(createGrid('g1'), 'g1', 'right', 'g2');
		root = addView(root, 'g2', 'down', 'g3');
		render(<GridView root={root} maximizedId={null} renderLeaf={(leaf) => <div data-testid={`leaf-${leaf.id}`} />} onResize={() => undefined} />);
		expect(screen.getByTestId('leaf-g1')).toBeInTheDocument();
		expect(screen.getByTestId('leaf-g2')).toBeInTheDocument();
		expect(screen.getByTestId('leaf-g3')).toBeInTheDocument();
	});

	it('渲染分支间分隔条（sash）', () => {
		const root = addView(createGrid('g1'), 'g1', 'right', 'g2');
		const { container } = render(<GridView root={root} maximizedId={null} renderLeaf={() => <div />} onResize={() => undefined} />);
		expect(container.querySelectorAll('.ref-editor-grid-sash').length).toBe(1);
	});

	it('拖拽分隔条触发 onResize（水平方向按 dx/宽度比例）', () => {
		const root = addView(createGrid('g1'), 'g1', 'right', 'g2');
		const onResize = jest.fn();
		const { container } = render(<GridView root={root} maximizedId={null} renderLeaf={() => <div />} onResize={onResize} />);

		const sash = container.querySelector('.ref-editor-grid-sash')!;
		// 模拟 branch 宽 400px，向右拖 40px → ratio 0.1
		jest.spyOn(sash.parentElement as HTMLElement, 'getBoundingClientRect').mockReturnValue({
			width: 400,
			height: 300,
			top: 0,
			left: 0,
			right: 400,
			bottom: 300,
			x: 0,
			y: 0,
			toJSON: () => undefined,
		} as DOMRect);

		fireEvent.mouseDown(sash, { button: 0, clientX: 200, clientY: 0 });
		fireEvent.mouseMove(window, { clientX: 240, clientY: 0 });
		fireEvent.mouseUp(window, { clientX: 240, clientY: 0 });

		expect(onResize).toHaveBeenCalledWith([], 0, 0.1, 400);
	});

	it('最大化叶：兄弟分支隐藏，目标叶独占', () => {
		const root = addView(createGrid('g1'), 'g1', 'right', 'g2');
		const { container } = render(
			<GridView root={root} maximizedId="g2" renderLeaf={(leaf) => <div data-testid={`leaf-${leaf.id}`} />} onResize={() => undefined} />
		);
		const leaves = container.querySelectorAll('.ref-editor-grid-leaf');
		// g2 叶无 display:none，g1 叶容器隐藏
		const hidden = Array.from(leaves).filter((el) => el.getAttribute('style')?.includes('display: none'));
		expect(hidden.length).toBe(1);
	});
});
