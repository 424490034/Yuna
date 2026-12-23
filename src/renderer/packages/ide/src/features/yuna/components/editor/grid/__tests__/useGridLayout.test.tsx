import { act, renderHook } from '@testing-library/react';
import { useGridLayout } from '../../../../../../../../agent-chat/src/components/editor/grid/useGridLayout';

describe('useGridLayout', () => {
	it('初始为单叶根', () => {
		const { result } = renderHook(() => useGridLayout('g1'));
		expect(result.current.root.children).toEqual([{ type: 'leaf', id: 'g1', size: 1 }]);
		expect(result.current.maximizedId).toBeNull();
		expect(result.current.getAllLeafIds()).toEqual(['g1']);
	});

	it('addView 增加叶并更新根', () => {
		const { result } = renderHook(() => useGridLayout('g1'));
		act(() => {
			result.current.addView('g1', 'right', 'g2');
		});
		expect(result.current.getAllLeafIds()).toEqual(['g1', 'g2']);
	});

	it('removeView 移除叶；最后一个叶不移除（保留空根）', () => {
		const { result } = renderHook(() => useGridLayout('g1'));
		act(() => {
			result.current.addView('g1', 'right', 'g2');
		});
		act(() => {
			result.current.removeView('g2');
		});
		expect(result.current.getAllLeafIds()).toEqual(['g1']);
		// 最后一个叶：gridModel.removeView 返回 null，hook 内部保留 createGrid(id) 空根
		act(() => {
			result.current.removeView('g1');
		});
		expect(result.current.getAllLeafIds()).toEqual(['g1']);
	});

	it('moveView 移动叶位置', () => {
		const { result } = renderHook(() => useGridLayout('g1'));
		act(() => {
			result.current.addView('g1', 'right', 'g2');
		});
		act(() => {
			result.current.addView('g2', 'right', 'g3');
		});
		act(() => {
			result.current.moveView('g3', 'g1', 'left');
		});
		expect(result.current.getAllLeafIds()).toEqual(['g3', 'g1', 'g2']);
	});

	it('resizeChildren 调整相邻份额', () => {
		const { result } = renderHook(() => useGridLayout('g1'));
		act(() => {
			result.current.addView('g1', 'right', 'g2');
		});
		act(() => {
			result.current.resizeChildren([], 0, 0.2);
		});
		const sizes = result.current.root.children.map((c) => c.size);
		expect(sizes[0]).toBeCloseTo(0.7);
		expect(sizes[1]).toBeCloseTo(0.3);
	});

	it('toggleMaximize 切换最大化状态', () => {
		const { result } = renderHook(() => useGridLayout('g1'));
		act(() => {
			result.current.addView('g1', 'right', 'g2');
		});
		act(() => {
			result.current.toggleMaximize('g2');
		});
		expect(result.current.maximizedId).toBe('g2');
		act(() => {
			result.current.toggleMaximize('g2');
		});
		expect(result.current.maximizedId).toBeNull();
	});

	it('toggleMaximize 切换到另一叶直接替换', () => {
		const { result } = renderHook(() => useGridLayout('g1'));
		act(() => {
			result.current.addView('g1', 'right', 'g2');
		});
		act(() => {
			result.current.toggleMaximize('g1');
		});
		act(() => {
			result.current.toggleMaximize('g2');
		});
		expect(result.current.maximizedId).toBe('g2');
	});

	it('distributeAll 均分全部份额', () => {
		const { result } = renderHook(() => useGridLayout('g1'));
		act(() => {
			result.current.addView('g1', 'right', 'g2', 'split');
		});
		act(() => {
			result.current.distributeAll();
		});
		const sizes = result.current.root.children.map((c) => c.size);
		expect(sizes[0]).toBeCloseTo(sizes[1]);
	});

	it('replaceRoot 替换整棵树（恢复/预设布局用）', () => {
		const { result } = renderHook(() => useGridLayout('g1'));
		act(() => {
			result.current.addView('g1', 'right', 'g2');
		});
		act(() => {
			result.current.replaceRoot(null);
		});
		expect(result.current.getAllLeafIds()).toEqual(['g1']);
	});
});
