/**
 * lspSymbolLookup — 符号规格解析、位置查找与文档符号匹配的单测。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { DocumentSymbol } from 'vscode-languageserver-protocol';
import {
	findSymbolInFile,
	formatMatchingDocumentSymbols,
	parseSymbolSpec,
	resolveSymbolColumn,
	resolveSymbolPosition,
} from './lspSymbolLookup';

/** 临时目录生命周期 */
let tempDir: string | undefined;

/** 创建临时目录并写入文件 */
async function makeFile(name: string, content: string): Promise<string> {
	tempDir = tempDir ?? (await fs.mkdtemp(path.join(os.tmpdir(), 'lsp-symbol-')));
	const filePath = path.join(tempDir, name);
	await fs.writeFile(filePath, content, 'utf8');
	return filePath;
}

/** 构造最小文档符号 */
function symbol(name: string, line: number, children?: DocumentSymbol[]): DocumentSymbol {
	const range = { start: { line, character: 0 }, end: { line, character: 1 } };
	return { name, kind: 12, range, selectionRange: range, children };
}

afterEach(async () => {
	if (tempDir) {
		await fs.rm(tempDir, { recursive: true, force: true });
		tempDir = undefined;
	}
});

describe('parseSymbolSpec', () => {
	it('无序号时取整串并按首次出现', () => {
		expect(parseSymbolSpec('target')).toEqual({ symbol: 'target', occurrence: 1 });
	});

	it('解析 name#N 的第 N 次出现', () => {
		expect(parseSymbolSpec('target#2')).toEqual({ symbol: 'target', occurrence: 2 });
	});

	it('私有字段名中的 # 归属符号本身', () => {
		expect(parseSymbolSpec('#name#2')).toEqual({ symbol: '#name', occurrence: 2 });
	});
});

describe('findSymbolInFile', () => {
	it('无行号时返回首个整词出现（列 0 起始）', async () => {
		const filePath = await makeFile('a.ts', 'const targetValue = 1;\nfunction target() {}\ntarget();\n');
		await expect(findSymbolInFile(filePath, 'target')).resolves.toEqual({ line: 2, character: 9 });
	});

	it('支持 name#N 取第 N 次出现', async () => {
		const filePath = await makeFile('a.ts', 'const targetValue = 1;\nfunction target() {}\ntarget();\n');
		await expect(findSymbolInFile(filePath, 'target#2')).resolves.toEqual({ line: 3, character: 0 });
	});

	it('不匹配被标识符包裹的子串', async () => {
		const filePath = await makeFile('a.ts', 'const targetValue = 1;\n');
		await expect(findSymbolInFile(filePath, 'target')).rejects.toThrow('Symbol "target" not found');
	});

	it('无精确匹配时回退大小写不敏感', async () => {
		const filePath = await makeFile('a.ts', 'const TARGET = 1;\n');
		await expect(findSymbolInFile(filePath, 'target')).resolves.toEqual({ line: 1, character: 6 });
	});

	it('出现次数越界时明确报错', async () => {
		const filePath = await makeFile('a.ts', 'target();\n');
		await expect(findSymbolInFile(filePath, 'target#3')).rejects.toThrow('occurrence 3 is out of bounds');
	});

	it('文件不存在时报错', async () => {
		await expect(findSymbolInFile(path.join(os.tmpdir(), 'missing-lsp-symbol.ts'), 'target')).rejects.toThrow(
			'File not found'
		);
	});
});

describe('resolveSymbolColumn', () => {
	it('指定行优先取首个整词列', async () => {
		const filePath = await makeFile('a.ts', 'const target = other + target;\n');
		await expect(resolveSymbolColumn(filePath, 1, 'target')).resolves.toBe(6);
	});

	it('同行多次出现时按序号取列', async () => {
		const filePath = await makeFile('a.ts', 'const target = other + target;\n');
		await expect(resolveSymbolColumn(filePath, 1, 'target#2')).resolves.toBe(23);
	});

	it('无符号时回退首个非空白列', async () => {
		const filePath = await makeFile('a.ts', '    call();\n');
		await expect(resolveSymbolColumn(filePath, 1)).resolves.toBe(4);
	});

	it('行内不存在符号时报错', async () => {
		const filePath = await makeFile('a.ts', 'const value = 1;\n');
		await expect(resolveSymbolColumn(filePath, 1, 'target')).rejects.toThrow('not found on line 1');
	});
});

describe('resolveSymbolPosition', () => {
	it('无行号时返回 1 起始的行列', async () => {
		const filePath = await makeFile('a.ts', 'function target() {}\n');
		await expect(resolveSymbolPosition({ filePath, symbolSpec: 'target' })).resolves.toEqual({
			line: 1,
			character: 10,
		});
	});

	it('指定行号时只解析列并转 1 起始', async () => {
		const filePath = await makeFile('a.ts', 'const target = 1;\n');
		await expect(resolveSymbolPosition({ filePath, symbolSpec: 'target', line: 1 })).resolves.toEqual({
			line: 1,
			character: 7,
		});
	});
});

describe('formatMatchingDocumentSymbols', () => {
	it('保留匹配符号并标注容器路径', () => {
		const tree = [symbol('Schema', 0, [symbol('isInt', 4), symbol('isString', 9)]), symbol('parseInt', 20)];
		const lines = formatMatchingDocumentSymbols(tree, 'isint');
		expect(lines).toHaveLength(1);
		expect(lines[0]).toContain('isInt');
		expect(lines[0]).toContain('@ line 5 (in Schema)');
	});

	it('无匹配返回空数组', () => {
		expect(formatMatchingDocumentSymbols([symbol('parseInt', 20)], 'missing')).toEqual([]);
	});
});
