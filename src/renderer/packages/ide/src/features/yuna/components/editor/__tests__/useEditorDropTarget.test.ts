import { computeDropZone } from '../useEditorDropTarget';

/** 命中测试容器尺寸（宽 300 高 300；中心并入区=10%..90% 内缩矩形） */
const W = 300;
const H = 300;

describe('useEditorDropTarget.computeDropZone（对齐 positionOverlay 语义）', () => {
	it('主轴三分线：右 1/3 命中 right、左 1/3 命中 left（sideBySide=right）', () => {
		expect(computeDropZone({ x: W - 20, y: H / 2 }, { width: W, height: H }, 'right', false)).toBe('right');
		expect(computeDropZone({ x: 20, y: H / 2 }, { width: W, height: H }, 'right', false)).toBe('left');
	});

	it('x 中带时上/下 10% 边缘带拆上下', () => {
		expect(computeDropZone({ x: W / 2, y: 20 }, { width: W, height: H }, 'right', false)).toBe('up');
		expect(computeDropZone({ x: W / 2, y: H - 20 }, { width: W, height: H }, 'right', false)).toBe('down');
	});

	it('x/y 均在中带 → center（并入组）', () => {
		expect(computeDropZone({ x: W / 2, y: H / 2 }, { width: W, height: H }, 'right', false)).toBe('center');
		expect(computeDropZone({ x: W / 2, y: H * 0.2 }, { width: W, height: H }, 'right', false)).toBe('center');
	});

	it('sideBySide=down 时主轴切换：下 1/3 优先 down、交叉带按 x 中线判左右', () => {
		expect(computeDropZone({ x: W / 2, y: H - 20 }, { width: W, height: H }, 'down', false)).toBe('down');
		// 左 10% 窄条（中心带外）→ x < w/2 → left；右 10% 窄条 → right
		expect(computeDropZone({ x: 20, y: H / 2 }, { width: W, height: H }, 'down', false)).toBe('left');
		expect(computeDropZone({ x: W - 20, y: H / 2 }, { width: W, height: H }, 'down', false)).toBe('right');
	});

	it('Alt 修饰键：强制并入组（禁用拆分，拖拽拆分偏好反转语义）', () => {
		expect(computeDropZone({ x: W - 20, y: H / 2 }, { width: W, height: H }, 'right', true)).toBe('center');
		expect(computeDropZone({ x: W / 2, y: 20 }, { width: W, height: H }, 'right', true)).toBe('center');
	});
});
