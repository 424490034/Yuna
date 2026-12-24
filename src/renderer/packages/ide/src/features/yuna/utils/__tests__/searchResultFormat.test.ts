/**
 * searchResultFormat 单测：结果行展示与剪贴板文本格式化的可观测行为。
 * 覆盖三处编辑器语义：多行匹配 +N 标记、复制命中的 `行,列: 内容` 格式、
 * hover 预览展示替换后内容。
 */
import {
	extraLineCountOf,
	formatAllResultsForClipboard,
	formatMatchForClipboard,
	lineNoTextOf,
	previewWithReplace,
	shouldShowLineNo,
} from '../../../../../../agent-chat/src/utils/searchResultFormat';

/** 构造单条匹配（默认单行、首个命中在列 0） */
function makeMatch(over: Partial<Parameters<typeof extraLineCountOf>[0]> = {}) {
	return {
		line: 10,
		endLine: 10,
		preview: 'const target = 1;',
		ranges: [{ start: 6, end: 12 }],
		...over,
	};
}

describe('extraLineCountOf（多行匹配跨行数）', () => {
	it('单行匹配为 0', () => {
		expect(extraLineCountOf(makeMatch())).toBe(0);
	});

	it('跨 3 行匹配为 3', () => {
		expect(extraLineCountOf(makeMatch({ line: 10, endLine: 13 }))).toBe(3);
	});

	it('结束行缺失按单行处理（不凭空多出 +N）', () => {
		expect(extraLineCountOf({ line: 10, preview: 'x', ranges: [] })).toBe(0);
	});

	it('结束行早于起始行（脏数据）按 0 处理', () => {
		expect(extraLineCountOf(makeMatch({ line: 10, endLine: 8 }))).toBe(0);
	});
});

describe('shouldShowLineNo（行号列可见性）', () => {
	it('开关开启时可见', () => {
		expect(shouldShowLineNo(makeMatch(), true)).toBe(true);
	});

	it('开关关闭且单行匹配时隐藏', () => {
		expect(shouldShowLineNo(makeMatch(), false)).toBe(false);
	});

	it('开关关闭但多行匹配时仍可见（需承载 +N 标记）', () => {
		expect(shouldShowLineNo(makeMatch({ endLine: 12 }), false)).toBe(true);
	});
});

describe('lineNoTextOf（行号列文本）', () => {
	it('开启时输出 `行:`', () => {
		expect(lineNoTextOf(makeMatch(), true)).toBe('10:');
	});

	it('多行匹配输出 `行:+N`', () => {
		expect(lineNoTextOf(makeMatch({ endLine: 13 }), true)).toBe('10:+3');
	});

	it('关闭行号时单行输出空串', () => {
		expect(lineNoTextOf(makeMatch(), false)).toBe('');
	});

	it('关闭行号时多行仍输出 +N（跨行信息不丢）', () => {
		expect(lineNoTextOf(makeMatch({ endLine: 12 }), false)).toBe('+2');
	});
});

describe('formatMatchForClipboard（复制命中行）', () => {
	it('输出 `行,列: 内容`', () => {
		expect(formatMatchForClipboard(makeMatch())).toBe('10,7: const target = 1;');
	});

	it('多字节字符按 UTF-8 偏移换算列（中文不串列）', () => {
		// 前缀「中文」为 2 字符 = 6 字节，命中起点字节 6 → 1-based 列 3
		const m = makeMatch({ preview: '中文target', ranges: [{ start: 6, end: 12 }] });
		expect(formatMatchForClipboard(m)).toBe('10,3: 中文target');
	});

	it('无命中区间时列回落为 1', () => {
		expect(formatMatchForClipboard(makeMatch({ ranges: [] }))).toBe('10,1: const target = 1;');
	});

	it('多行匹配后续行用 `行: 内容`（无列号）', () => {
		const m = makeMatch({ preview: 'line one\nline two\nline three', ranges: [{ start: 0, end: 8 }] });
		expect(formatMatchForClipboard(m)).toBe('10,1: line one\n11: line two\n12: line three');
	});
});

describe('previewWithReplace（hover 预览展示替换后内容）', () => {
	it('替换文本为空时原样返回', () => {
		expect(previewWithReplace(makeMatch(), '')).toBe('const target = 1;');
	});

	it('把命中片段换成替换文本', () => {
		expect(previewWithReplace(makeMatch(), 'needle')).toBe('const needle = 1;');
	});

	it('同行多处命中全部替换', () => {
		const m = makeMatch({ preview: 'aa bb aa', ranges: [{ start: 0, end: 2 }, { start: 6, end: 8 }] });
		expect(previewWithReplace(m, 'X')).toBe('X bb X');
	});

	it('区间非法时原样返回（不产出畸形文本）', () => {
		expect(previewWithReplace(makeMatch({ ranges: [] }), 'X')).toBe('const target = 1;');
	});
});

describe('formatAllResultsForClipboard（复制全部结果）', () => {
	it('按文件分块，块内缩进', () => {
		const text = formatAllResultsForClipboard([
			{ rel: 'src/a.ts', matches: [makeMatch({ line: 1, preview: 'foo', ranges: [{ start: 0, end: 3 }] })] },
			{ rel: 'src/b.ts', matches: [makeMatch({ line: 5, preview: 'bar', ranges: [{ start: 0, end: 3 }] })] },
		]);
		expect(text).toBe('src/a.ts\n  1,1: foo\n\nsrc/b.ts\n  5,1: bar');
	});

	it('上下文行不计入（只导出真实命中）', () => {
		const text = formatAllResultsForClipboard([
			{
				rel: 'a.ts',
				matches: [
					makeMatch({ line: 1, preview: 'hit', ranges: [{ start: 0, end: 3 }] }),
					makeMatch({ line: 2, preview: 'ctx', ranges: [], isContext: true }),
				],
			},
		]);
		expect(text).toBe('a.ts\n  1,1: hit');
	});

	it('仅含上下文行的文件被跳过', () => {
		const text = formatAllResultsForClipboard([
			{ rel: 'a.ts', matches: [makeMatch({ isContext: true, ranges: [] })] },
		]);
		expect(text).toBe('');
	});

	it('空结果集返回空串（不产出只有空行的噪声）', () => {
		expect(formatAllResultsForClipboard([])).toBe('');
	});
});
