/**
 * read 结果分流核心测试：Markdown、图片尺寸、编号代码与缺字段回退。
 */
import { parseNumberedReadLines } from '../../../../../../agent-chat/src/utils/readResultParseCore';
import { isReadToolName, resolveReadResultView } from '../../../../../../agent-chat/src/utils/readResultViewCore';

describe('parseNumberedReadLines', () => {
	it('解析编号行并保留空行', () => {
		const lines = parseNumberedReadLines('  1|# 标题\n\n  3|正文');
		expect(lines).toEqual([
			{ text: '  1|# 标题', lineNo: 1, matchText: '# 标题' },
			{ text: '' },
			{ text: '  3|正文', lineNo: 3, matchText: '正文' },
		]);
	});

	it('解析冒号编号行（实际 read 输出）', () => {
		const lines = parseNumberedReadLines('[docs/guide.md#A1B2]\n1:# 标题\n2:\n3:正文');
		expect(lines).toEqual([
			{ text: '[docs/guide.md#A1B2]' },
			{ text: '1:# 标题', lineNo: 1, matchText: '# 标题' },
			{ text: '2:', lineNo: 2, matchText: '' },
			{ text: '3:正文', lineNo: 3, matchText: '正文' },
		]);
	});

	it('解析带有 CRLF 行尾的编号行', () => {
		const lines = parseNumberedReadLines('1:# 标题\r\n2:正文\r');
		expect(lines).toEqual([
			{ text: '1:# 标题\r', lineNo: 1, matchText: '# 标题' },
			{ text: '2:正文\r', lineNo: 2, matchText: '正文' },
		]);
	});

	it('空结果返回空数组', () => {
		expect(parseNumberedReadLines('')).toEqual([]);
	});
});

describe('resolveReadResultView Markdown 分流', () => {
	it('contentType 为 text/markdown 时渲染 Markdown 并去掉行号', () => {
		const view = resolveReadResultView({
			path: 'docs/guide.txt',
			contentType: 'text/markdown; charset=utf-8',
			lines: parseNumberedReadLines('  1|# 标题\n  2|\n  3|正文'),
		});
		expect(view.kind).toBe('markdown');
		expect(view.hasContentType).toBe(true);
		expect(view.markdownText).toBe('# 标题\n\n正文');
	});

	it('缺少 contentType 时按 .md 扩展名分流', () => {
		const view = resolveReadResultView({
			path: 'docs/README.md',
			lines: parseNumberedReadLines('  1|# 标题'),
		});
		expect(view.kind).toBe('markdown');
		expect(view.hasContentType).toBe(false);
	});

	it('冒号编号与 hashline 头不进入 Markdown 正文', () => {
		const view = resolveReadResultView({
			path: 'docs/README.md',
			lines: parseNumberedReadLines('[docs/README.md#A1B2]\n1:# 标题\n2:\n3:正文'),
		});
		expect(view.kind).toBe('markdown');
		expect(view.markdownText).toBe('# 标题\n\n正文');
	});

	it('内容为空时仍标记 Markdown，由渲染层展示空态', () => {
		const view = resolveReadResultView({
			path: 'docs/empty.md',
			lines: [],
		});
		expect(view.kind).toBe('markdown');
		expect(view.markdownText).toBe('');
	});

	it('显式非 Markdown contentType 优先于扩展名', () => {
		const view = resolveReadResultView({
			path: 'docs/README.md',
			contentType: 'text/plain',
			lines: parseNumberedReadLines('  1|# 标题'),
		});
		expect(view.kind).toBe('code');
		expect(view.hasContentType).toBe(true);
	});
});

describe('resolveReadResultView 图片分流与尺寸', () => {
	it('媒体字段命中图片时透出文件名与显式宽高', () => {
		const view = resolveReadResultView({
			path: 'shots/cover.png',
			mediaPath: '/ws/shots/cover.png',
			displayTargets: ['shots/cover.png'],
			width: 640,
			height: 480,
			lines: [],
		});
		expect(view.kind).toBe('image');
		expect(view.image).toEqual({ fileName: 'cover.png', width: 640, height: 480 });
	});

	it('缺少显式宽高时从真实结果文本解析尺寸', () => {
		const view = resolveReadResultView({
			path: 'shots/cover.png',
			contentType: 'image/png',
			mediaPath: '/ws/shots/cover.png',
			rawResult: '[Image: image/png 1024x768]',
		});
		expect(view.kind).toBe('image');
		expect(view.image).toEqual({ fileName: 'cover.png', width: 1024, height: 768 });
	});

	it('声明图片但无可解析目标时回退编号代码', () => {
		const view = resolveReadResultView({
			contentType: 'image/png',
			rawResult: '图片读取失败',
		});
		expect(view.kind).toBe('code');
		expect(view.lines).toEqual([{ text: '图片读取失败' }]);
	});
});

describe('resolveReadResultView 普通代码与回退', () => {
	it('普通源码保持编号代码行', () => {
		const lines = parseNumberedReadLines('  1|const a = 1;\n  2|export default a;');
		const view = resolveReadResultView({
			path: 'src/index.ts',
			lines,
		});
		expect(view.kind).toBe('code');
		expect(view.lines).toEqual(lines);
	});

	it('所有字段缺失时回退编号代码', () => {
		const view = resolveReadResultView({
			rawResult: '  1|plain',
		});
		expect(view.kind).toBe('code');
		expect(view.lines).toEqual([{ text: '  1|plain', lineNo: 1, matchText: 'plain' }]);
	});
});

describe('isReadToolName', () => {
	it('识别 read 工具别名', () => {
		expect(isReadToolName('read')).toBe(true);
		expect(isReadToolName('Read')).toBe(true);
		expect(isReadToolName('read_file')).toBe(true);
		expect(isReadToolName('grep')).toBe(false);
	});
});
