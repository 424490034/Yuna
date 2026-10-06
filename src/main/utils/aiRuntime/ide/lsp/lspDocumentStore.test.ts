/**
 * @jest-environment node
 */
// info jsdom 下 vscode-languageserver-textdocument 会被解析到 browser/ESM 构建而解析失败
import { LspDocumentStore } from './lspDocumentStore';

/** 文档 uri 常量 */
const URI = 'file:///workspace/a.py';

describe('LspDocumentStore 打开与版本', () => {
	it('打开文档返回 didOpen 参数并标记为已打开', () => {
		const store = new LspDocumentStore();
		const params = store.open(URI, 'python', 'x = 1\n');
		expect(params).toEqual({
			textDocument: { uri: URI, languageId: 'python', version: 1, text: 'x = 1\n' },
		});
		expect(store.isOpen(URI)).toBe(true);
		expect(store.getVersion(URI)).toBe(1);
		expect(store.getText(URI)).toBe('x = 1\n');
	});

	it('重复打开同一 uri 时版本重置为 1', () => {
		const store = new LspDocumentStore();
		store.open(URI, 'python', 'a');
		store.update(URI, 'b');
		expect(store.getVersion(URI)).toBe(2);
		store.open(URI, 'python', 'c');
		expect(store.getVersion(URI)).toBe(1);
		expect(store.getText(URI)).toBe('c');
		expect(store.listUris()).toEqual([URI]);
	});
});

describe('LspDocumentStore 变更同步', () => {
	it('更新文档时版本单调递增并回传全文', () => {
		const store = new LspDocumentStore();
		store.open(URI, 'python', 'a');
		const first = store.update(URI, 'ab');
		const second = store.update(URI, 'abc');
		expect(first).toEqual({
			textDocument: { uri: URI, version: 2 },
			contentChanges: [{ text: 'ab' }],
		});
		expect(second?.textDocument.version).toBe(3);
		expect(second?.contentChanges).toEqual([{ text: 'abc' }]);
		expect(store.getText(URI)).toBe('abc');
	});

	it('更新未打开的文档返回 null（调用方跳过同步）', () => {
		const store = new LspDocumentStore();
		expect(store.update('file:///workspace/never.py', 'x')).toBeNull();
		expect(store.isOpen('file:///workspace/never.py')).toBe(false);
	});
});

describe('LspDocumentStore 关闭与快照', () => {
	it('关闭文档返回 didClose 参数并清理状态', () => {
		const store = new LspDocumentStore();
		store.open(URI, 'python', 'a');
		expect(store.close(URI)).toEqual({ textDocument: { uri: URI } });
		expect(store.isOpen(URI)).toBe(false);
		expect(store.getVersion(URI)).toBeNull();
		expect(store.getText(URI)).toBeNull();
	});

	it('关闭未打开的文档返回 null 且不抛错', () => {
		const store = new LspDocumentStore();
		expect(store.close('file:///workspace/never.py')).toBeNull();
	});

	it('快照按打开顺序返回 uri 与当前语言、全文', () => {
		const store = new LspDocumentStore();
		store.open('file:///a.py', 'python', 'p');
		store.open('file:///b.ts', 'typescript', 't');
		store.update('file:///a.py', 'p2');
		expect(store.snapshot()).toEqual([
			{ uri: 'file:///a.py', languageId: 'python', text: 'p2' },
			{ uri: 'file:///b.ts', languageId: 'typescript', text: 't' },
		]);
	});

	it('清空后无任何已打开文档', () => {
		const store = new LspDocumentStore();
		store.open(URI, 'python', 'a');
		store.clear();
		expect(store.listUris()).toEqual([]);
		expect(store.snapshot()).toEqual([]);
	});
});
