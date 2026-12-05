/**
 * @jest-environment node
 */
// info 本模块类型来自协议包，测试同环境以复用其类型导出
import type { CompletionItem, Diagnostic, Location, LocationLink } from 'vscode-languageserver-protocol';
import {
	toDiagnosticSeverity,
	toMonacoCompletionItem,
	toMonacoCompletionItems,
	toMonacoCompletionList,
	toMonacoDiagnostics,
	toMonacoHoverMarkdown,
	toMonacoLocations,
	toMonacoTextEdits,
} from './lspResultMapping';

describe('toMonacoTextEdits', () => {
	it('把 0 起始区间换算为 1 起始并透传文本', () => {
		expect(toMonacoTextEdits([{ range: { start: { line: 0, character: 0 }, end: { line: 1, character: 2 } }, newText: 'x' }])).toEqual([
			{ range: { startLineNumber: 1, startColumn: 1, endLineNumber: 2, endColumn: 3 }, newText: 'x' },
		]);
	});

	it('空输入与缺区间项被过滤', () => {
		expect(toMonacoTextEdits(undefined)).toEqual([]);
		expect(toMonacoTextEdits([])).toEqual([]);
	});
});

describe('toMonacoCompletionItem', () => {
	it('透传 label / kind / detail / 过滤排序文本与提交字符', () => {
		const item: CompletionItem = {
			label: 'print',
			kind: 3,
			detail: 'builtin',
			filterText: 'pri',
			sortText: '0',
			commitCharacters: ['.'],
		};
		expect(toMonacoCompletionItem(item)).toEqual({
			label: 'print',
			kind: 3,
			detail: 'builtin',
			filterText: 'pri',
			sortText: '0',
			commitCharacters: ['.'],
		});
	});

	it('文档支持纯文本与 MarkupContent（后者转 Markdown）', () => {
		expect(toMonacoCompletionItem({ label: 'a', documentation: 'plain' }).documentation).toBe('plain');
		expect(
			toMonacoCompletionItem({ label: 'a', documentation: { kind: 'markdown', value: '**b**' } }).documentation
		).toBe('**b**');
	});

	it('空 insertText 不定制，代码片段格式映射为 Monaco 位标志 4', () => {
		expect(toMonacoCompletionItem({ label: 'a', insertText: '' }).insertText).toBeUndefined();
		expect(toMonacoCompletionItem({ label: 'a', insertText: 'x' }).insertText).toBe('x');
		expect(toMonacoCompletionItem({ label: 'a', insertTextFormat: 2 }).insertTextRules).toBe(4);
		expect(toMonacoCompletionItem({ label: 'a', insertTextFormat: 1 }).insertTextRules).toBeUndefined();
	});

	it('textEdit 与 additionalTextEdits 均换算区间', () => {
		const dto = toMonacoCompletionItem({
			label: 'a',
			textEdit: { range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } }, newText: 'b' },
			additionalTextEdits: [
				{ range: { start: { line: 2, character: 0 }, end: { line: 2, character: 0 } }, newText: 'import x\n' },
			],
		});
		expect(dto.textEdit).toEqual({
			range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 2 },
			newText: 'b',
		});
		expect(dto.additionalTextEdits).toEqual([
			{
				range: { startLineNumber: 3, startColumn: 1, endLineNumber: 3, endColumn: 1 },
				newText: 'import x\n',
			},
		]);
	});
});

describe('toMonacoCompletionItems', () => {
	it('兼容数组与 CompletionList 两种响应形态', () => {
		expect(toMonacoCompletionItems([{ label: 'a' }])).toHaveLength(1);
		expect(toMonacoCompletionItems({ isIncomplete: false, items: [{ label: 'b' }] })).toHaveLength(1);
		expect(toMonacoCompletionItems(null)).toEqual([]);
	});
});

describe('toMonacoCompletionList', () => {
	it('CompletionList 形态透传 isIncomplete 与条目（服务器声明还有更多）', () => {
		const result = toMonacoCompletionList({ isIncomplete: true, items: [{ label: 'charAt(int arg0) : char' }] });
		expect(result.items).toHaveLength(1);
		expect(result.isIncomplete).toBe(true);
	});

	it('CompletionList 声明完整时 isIncomplete 为 false', () => {
		const result = toMonacoCompletionList({ isIncomplete: false, items: [{ label: 'length() : int' }] });
		expect(result.items).toHaveLength(1);
		expect(result.isIncomplete).toBe(false);
	});

	it('数组形态（无标记）视为完整结果', () => {
		const result = toMonacoCompletionList([{ label: 'a' }]);
		expect(result.items).toHaveLength(1);
		expect(result.isIncomplete).toBe(false);
	});

	it('空输入返回空条目且不标记不完整', () => {
		expect(toMonacoCompletionList(null)).toEqual({ items: [], isIncomplete: false });
		expect(toMonacoCompletionList(undefined)).toEqual({ items: [], isIncomplete: false });
	});
});

describe('toMonacoHoverMarkdown', () => {
	it('MarkupContent 转 Markdown，代码块带语言标识', () => {
		expect(toMonacoHoverMarkdown({ contents: { kind: 'markdown', value: 'hi' } })).toBe('hi');
		expect(
			toMonacoHoverMarkdown({ contents: [{ language: 'python', value: 'def f():' }] })
		).toBe('```python\ndef f():\n```');
	});

	it('无内容返回空串', () => {
		expect(toMonacoHoverMarkdown(null)).toBe('');
		expect(toMonacoHoverMarkdown({ contents: '' })).toBe('');
	});
});

describe('toMonacoLocations', () => {
	it('单个 Location 与数组均换算', () => {
		const location: Location = {
			uri: 'file:///a.py',
			range: { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } },
		};
		expect(toMonacoLocations(location)).toEqual([
			{ uri: 'file:///a.py', range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 4 } },
		]);
		expect(toMonacoLocations([location])).toHaveLength(1);
	});

	it('LocationLink 取 targetUri 与选区区间', () => {
		const link: LocationLink = {
			targetUri: 'file:///b.py',
			targetRange: { start: { line: 0, character: 0 }, end: { line: 5, character: 0 } },
			targetSelectionRange: { start: { line: 1, character: 2 }, end: { line: 1, character: 5 } },
		};
		expect(toMonacoLocations([link])).toEqual([
			{ uri: 'file:///b.py', range: { startLineNumber: 2, startColumn: 3, endLineNumber: 2, endColumn: 6 } },
		]);
	});

	it('多定义全部保留并按 uri / 区间稳定排序', () => {
		const locations: Location[] = [
			{ uri: 'file:///b.py', range: { start: { line: 4, character: 0 }, end: { line: 4, character: 2 } } },
			{ uri: 'file:///a.py', range: { start: { line: 9, character: 3 }, end: { line: 9, character: 5 } } },
			{ uri: 'file:///a.py', range: { start: { line: 1, character: 2 }, end: { line: 1, character: 4 } } },
		];
		expect(toMonacoLocations(locations)).toEqual([
			{ uri: 'file:///a.py', range: { startLineNumber: 2, startColumn: 3, endLineNumber: 2, endColumn: 5 } },
			{ uri: 'file:///a.py', range: { startLineNumber: 10, startColumn: 4, endLineNumber: 10, endColumn: 6 } },
			{ uri: 'file:///b.py', range: { startLineNumber: 5, startColumn: 1, endLineNumber: 5, endColumn: 3 } },
		]);
	});

	it('重复位置去重后只保留一条', () => {
		const location: Location = {
			uri: 'file:///a.py',
			range: { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } },
		};
		const link: LocationLink = {
			targetUri: 'file:///a.py',
			targetRange: { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } },
			targetSelectionRange: { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } },
		};
		expect(toMonacoLocations([location, location, link] as unknown as Location[])).toHaveLength(1);
	});

	it('LocationLink 缺少选区区间时回落 targetRange', () => {
		const link = {
			targetUri: 'file:///c.py',
			targetRange: { start: { line: 3, character: 1 }, end: { line: 3, character: 6 } },
		} as unknown as LocationLink;
		expect(toMonacoLocations([link])).toEqual([
			{ uri: 'file:///c.py', range: { startLineNumber: 4, startColumn: 2, endLineNumber: 4, endColumn: 7 } },
		]);
	});

	it('缺字段 / 越界条目跳过且不中断其余结果', () => {
		const raw = [
			{ uri: 'file:///a.py' },
			null,
			{ targetUri: 'file:///b.py' },
			{ uri: '', range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } } },
			{ uri: 'file:///ok.py', range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } } },
		] as unknown as Location[];
		expect(toMonacoLocations(raw)).toEqual([
			{ uri: 'file:///ok.py', range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 2 } },
		]);
	});

	it('空响应返回空数组', () => {
		expect(toMonacoLocations(null)).toEqual([]);
		expect(toMonacoLocations(undefined)).toEqual([]);
		expect(toMonacoLocations([])).toEqual([]);
	});
});

describe('诊断换算', () => {
	it('严重级别 1/2 归 error/warning，其余归 info', () => {
		expect(toDiagnosticSeverity(1)).toBe('error');
		expect(toDiagnosticSeverity(2)).toBe('warning');
		expect(toDiagnosticSeverity(3)).toBe('info');
		expect(toDiagnosticSeverity(4)).toBe('info');
		expect(toDiagnosticSeverity(undefined)).toBe('info');
	});

	it('诊断位置换算为 1 起始并保留消息与级别', () => {
		const diagnostics: Diagnostic[] = [
			{
				message: 'undefined name',
				severity: 1,
				range: { start: { line: 4, character: 2 }, end: { line: 4, character: 7 } },
			},
		];
		expect(toMonacoDiagnostics(diagnostics)).toEqual([
			{ line: 5, character: 3, endLine: 5, endCharacter: 8, message: 'undefined name', severity: 'error' },
		]);
		expect(toMonacoDiagnostics(undefined)).toEqual([]);
	});
});
