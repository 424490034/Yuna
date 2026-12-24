/**
 * explorerDropImport 拖出 URI 工具测试 — uri-list 构造（Windows 反斜杠/中文路径/多文件/注释行）、
 * uri-list 解析回绝对路径（三斜杠盘符/解码失败丢弃）、拖出来源标记 MIME 判定。
 */

import {
	EXPLORER_DRAGOUT_MIME,
	EXPLORER_DRAG_MIME,
	buildFileUriList,
	isExplorerDragOutDrag,
	isExternalFilesDrag,
	isInternalExplorerDrag,
	parseFileUriList,
} from '../../../../../../agent-chat/src/utils/explorerDropImport';

describe('拖出 uri-list 构造（buildFileUriList）', () => {
	it('Windows 反斜杠路径归一为正斜杠 file:// URI', () => {
		expect(buildFileUriList(['D:\\code\\proj\\a.ts'])).toBe('file://D:/code/proj/a.ts');
	});

	it('中文路径经 encodeURI 编码保留可解码性', () => {
		expect(buildFileUriList(['D:\\proj\\中文\\文件.ts'])).toBe(
			`file://D:/proj/${encodeURIComponent('中文')}/${encodeURIComponent('文件')}.ts`
		);
	});

	it('多文件以 CRLF 连接（每行一条）', () => {
		const list = buildFileUriList(['D:/p/a.ts', 'D:/p/b.ts']);
		expect(list).toBe('file://D:/p/a.ts\r\nfile://D:/p/b.ts');
		expect(list.split('\r\n')).toHaveLength(2);
	});

	it('空批次产出空串', () => {
		expect(buildFileUriList([])).toBe('');
	});

	it('URI 保留字符（空格）按 RFC 3986 编码', () => {
		expect(buildFileUriList(['D:/my dir/a b.ts'])).toBe('file://D:/my%20dir/a%20b.ts');
	});
});

describe('拖出 uri-list 解析（parseFileUriList）', () => {
	it('往返：构造后解析还原绝对路径（Windows 反斜杠）', () => {
		const raw = buildFileUriList(['D:\\code\\proj\\src\\a.ts']);
		expect(parseFileUriList(raw)).toEqual(['D:/code/proj/src/a.ts']);
	});

	it('往返：中文路径解码还原', () => {
		const raw = buildFileUriList(['D:\\项目\\目录\\说明 文档.md']);
		expect(parseFileUriList(raw)).toEqual(['D:/项目/目录/说明 文档.md']);
	});

	it('多行解析逐条还原（CRLF 与 LF 均可）', () => {
		const raw = 'file://D:/p/a.ts\r\nfile://D:/p/b.ts\nfile://D:/p/c.ts';
		expect(parseFileUriList(raw)).toEqual(['D:/p/a.ts', 'D:/p/b.ts', 'D:/p/c.ts']);
	});

	it('三斜杠盘符形态归一剥去领头斜杠', () => {
		expect(parseFileUriList('file:///D:/p/a.ts')).toEqual(['D:/p/a.ts']);
	});

	it('空串/null/undefined 返回空数组', () => {
		expect(parseFileUriList('')).toEqual([]);
		expect(parseFileUriList(null)).toEqual([]);
		expect(parseFileUriList(undefined)).toEqual([]);
	});

	it('# 注释行与空行跳过', () => {
		const raw = '# comment line\r\n\r\nfile://D:/p/a.ts';
		expect(parseFileUriList(raw)).toEqual(['D:/p/a.ts']);
	});

	it('非 file:// 行与解码失败行丢弃', () => {
		const raw = 'http://example.com/x\r\nfile://%E0%A4%A\r\nfile://D:/p/a.ts';
		expect(parseFileUriList(raw)).toEqual(['D:/p/a.ts']);
	});
});

describe('拖出来源标记判定（isExplorerDragOutDrag）', () => {
	it('含拖出标记 MIME 即判定为树拖出', () => {
		expect(isExplorerDragOutDrag([EXPLORER_DRAGOUT_MIME, 'text/uri-list'])).toBe(true);
	});

	it('仅 uri-list 无标记不判定为树拖出（外部程序携带 uri-list 场景不误开档）', () => {
		expect(isExplorerDragOutDrag(['text/uri-list'])).toBe(false);
	});

	it('仓内拖拽 MIME 与 Files 均不判定为树拖出', () => {
		expect(isExplorerDragOutDrag([EXPLORER_DRAG_MIME])).toBe(false);
		expect(isExplorerDragOutDrag(['Files'])).toBe(false);
	});

	it('与既有判定互斥：树拖出非仓内也非仓外 Files', () => {
		const types = [EXPLORER_DRAGOUT_MIME, 'text/uri-list'];
		expect(isExplorerDragOutDrag(types)).toBe(true);
		expect(isInternalExplorerDrag(types)).toBe(false);
		expect(isExternalFilesDrag(types)).toBe(false);
	});
});
