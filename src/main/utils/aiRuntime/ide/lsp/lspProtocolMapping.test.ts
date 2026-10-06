import {
	markupToMarkdown,
	toLspPosition,
	toMonacoLocation,
	toMonacoPosition,
	toMonacoRange,
	toMonacoRangeFromPositionOrRange,
} from './lspProtocolMapping';

describe('位置换算（LSP 0 起始 ↔ Monaco 1 起始）', () => {
	it('LSP 位置转 Monaco 位置', () => {
		expect(toMonacoPosition({ line: 0, character: 0 })).toEqual({ lineNumber: 1, column: 1 });
		expect(toMonacoPosition({ line: 11, character: 4 })).toEqual({ lineNumber: 12, column: 5 });
	});

	it('Monaco 位置转 LSP 位置', () => {
		expect(toLspPosition({ lineNumber: 1, column: 1 })).toEqual({ line: 0, character: 0 });
		expect(toLspPosition({ lineNumber: 12, column: 5 })).toEqual({ line: 11, character: 4 });
	});

	it('两向换算互为逆运算', () => {
		const monaco = { lineNumber: 37, column: 9 };
		expect(toMonacoPosition(toLspPosition(monaco))).toEqual(monaco);
	});
});

describe('区间换算', () => {
	it('LSP 区间转 Monaco 区间', () => {
		expect(
			toMonacoRange({
				start: { line: 2, character: 3 },
				end: { line: 2, character: 8 },
			})
		).toEqual({ startLineNumber: 3, startColumn: 4, endLineNumber: 3, endColumn: 9 });
	});

	it('仅返回位置时按零宽区间处理', () => {
		expect(toMonacoRangeFromPositionOrRange({ line: 4, character: 1 })).toEqual({
			startLineNumber: 5,
			startColumn: 2,
			endLineNumber: 5,
			endColumn: 2,
		});
	});

	it('传入区间时原样换算', () => {
		expect(
			toMonacoRangeFromPositionOrRange({
				start: { line: 0, character: 0 },
				end: { line: 1, character: 0 },
			})
		).toEqual({ startLineNumber: 1, startColumn: 1, endLineNumber: 2, endColumn: 1 });
	});
});

describe('markupToMarkdown', () => {
	it('纯字符串原样返回', () => {
		expect(markupToMarkdown('int')).toBe('int');
	});

	it('Markdown 内容对象取 value', () => {
		expect(markupToMarkdown({ value: '**bold**' })).toBe('**bold**');
	});

	it('带语言标识的内容包为代码块', () => {
		expect(markupToMarkdown({ language: 'python', value: 'def f():' })).toBe('```python\ndef f():\n```');
	});

	it('数组按空行拼接并丢弃空块', () => {
		expect(markupToMarkdown(['第一段', '', { value: '第二段' }])).toBe('第一段\n\n第二段');
	});

	it('空输入返回空串', () => {
		expect(markupToMarkdown(null)).toBe('');
		expect(markupToMarkdown(undefined)).toBe('');
		expect(markupToMarkdown([])).toBe('');
	});
});

describe('toMonacoLocation', () => {
	it('保留 uri 并换算区间', () => {
		expect(
			toMonacoLocation({
				uri: 'file:///d%3A/work/a.ts',
				range: { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } },
			})
		).toEqual({
			uri: 'file:///d%3A/work/a.ts',
			range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 4 },
		});
	});
});
