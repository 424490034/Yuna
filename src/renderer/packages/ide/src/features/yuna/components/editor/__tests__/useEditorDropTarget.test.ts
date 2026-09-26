import { computeDropZone } from '../useEditorDropTarget';

/** 边缘命中测试（宽度 400 高度 300 容器） */
const W = 400;
const H = 300;

describe('useEditorDropTarget.computeDropZone', () => {
	it('主方向 right 优先：右侧 1/3 命中 zone=right', () => {
		expect(computeDropZone({ x: W - 20, y: H / 2 }, { width: W, height: H }, 'right', false)).toBe('right');
	});

	it('主方向 right 时下边缘阈值 10%（编辑器层）：底部命中 zone=down', () => {
		expect(computeDropZone({ x: W / 2, y: H - 10 }, { width: W, height: H }, 'right', false)).toBe('down');
	});

	it('中部命中 zone=center（并入组）', () => {
		expect(computeDropZone({ x: W / 2, y: H / 2 }, { width: W, height: H }, 'right', false)).toBe('center');
	});

	it('openSideBySideDirection=down 时下边缘阈值 33% 且优先 down', () => {
		expect(computeDropZone({ x: W / 2, y: H - 20 }, { width: W, height: H }, 'down', false)).toBe('down');
		// 右缘在 down 主向下取 10% 阈值
		expect(computeDropZone({ x: W - 20, y: H / 2 }, { width: W, height: H }, 'down', false)).toBe('right');
	});

	it('Alt 修饰键切换拆分方向（主 right 时命中右缘改判 down）', () => {
		expect(computeDropZone({ x: W - 20, y: H / 2 }, { width: W, height: H }, 'right', true)).toBe('down');
	});

	it('左缘命中 zone=left', () => {
		expect(computeDropZone({ x: 20, y: H / 2 }, { width: W, height: H }, 'right', false)).toBe('left');
	});

	it('上缘命中 zone=up', () => {
		expect(computeDropZone({ x: W / 2, y: 20 }, { width: W, height: H }, 'right', false)).toBe('up');
	});
});
