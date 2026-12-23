/**
 * write 结果图元识别/行数/可执行判定纯函数测试。
 */
import {
	FIGURE_PREVIEW_LINES,
	countWriteLines,
	detectFigureFence,
	isBinaryWriteContent,
	isExecutableWriteResult,
} from '../../../../../../agent-chat/src/utils/writeResultFigure';

describe('writeResultFigure', () => {
	/** 按扩展名识别图元围栏 */
	it('按扩展名识别 svg/mermaid/3D', () => {
		expect(detectFigureFence('assets/logo.svg', '<svg></svg>')).toBe('svg');
		expect(detectFigureFence('flow.mmd', 'graph TD; A-->B')).toBe('mermaid');
		expect(detectFigureFence('model.stl', 'solid x')).toBe('stl');
	});

	/** 扩展名未知时按内容识别图元 */
	it('按内容识别 svg/mermaid/3D', () => {
		expect(detectFigureFence('diagram', 'graph TD; A-->B')).toBe('mermaid');
		expect(detectFigureFence('icon', '<?xml version="1.0"?>\n<svg width="1"></svg>')).toBe('svg');
		expect(detectFigureFence('mesh', 'ply\nformat ascii 1.0')).toBe('ply');
	});

	/** 普通代码文件不参与内容嗅探 */
	it('代码扩展名不会被内容误判为图元', () => {
		expect(detectFigureFence('component.tsx', '<svg></svg>')).toBeUndefined();
		expect(detectFigureFence('src/a.ts', 'const value = 1;')).toBeUndefined();
	});

	/** 空内容不产生图元 */
	it('空内容不识别图元', () => {
		expect(detectFigureFence('assets/logo.svg', '   ')).toBeUndefined();
	});

	/** 行数统计（空内容为 0） */
	it('统计写入行数', () => {
		expect(countWriteLines('')).toBe(0);
		expect(countWriteLines('a')).toBe(1);
		expect(countWriteLines('a\nb\nc')).toBe(3);
	});

	/** 可执行徽标只认真实结果声明 */
	it('仅在结果声明可执行时识别', () => {
		expect(isExecutableWriteResult('Successfully wrote 10 bytes\n[Notice: Made executable via chmod +x]')).toBe(
			true,
		);
		expect(isExecutableWriteResult('Successfully wrote 10 bytes')).toBe(false);
		expect(isExecutableWriteResult(undefined)).toBe(false);
	});

	/** 二进制 NUL 检测 */
	it('识别二进制内容', () => {
		expect(isBinaryWriteContent('a\u0000b')).toBe(true);
		expect(isBinaryWriteContent('plain text')).toBe(false);
	});

	/** 图元折叠阈值固定为 26 行 */
	it('图元折叠阈值为 26 行', () => {
		expect(FIGURE_PREVIEW_LINES).toBe(26);
	});
});
