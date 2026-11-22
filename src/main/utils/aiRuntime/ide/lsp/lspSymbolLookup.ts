/**
 * lspSymbolLookup — 符号规格解析、位置查找与文档符号匹配。
 *
 * 符号规格为 `name` 或 `name#N`（第 N 次整词出现）；未给行号时按整文件查找。
 * 返回列号沿用协议口径（0 起始），对外查询入口再换算为 1 起始。
 */
import fs from 'node:fs/promises';
import type { DocumentSymbol } from 'vscode-languageserver-protocol';

/** 纯标识符判定（命中时要求整词边界） */
const BARE_IDENTIFIER_RE = /^[$A-Za-z_][\w$]*$/;

/** 标识符字符判定 */
const IDENTIFIER_CHAR_RE = /[A-Za-z0-9_$]/;

/** 符号规格解析结果 */
export interface ParsedSymbolSpec {
	/** 符号名 */
	symbol: string;
	/** 第几次出现（1 起始） */
	occurrence: number;
}

/** 符号位置（行 1 起始，列 0 起始） */
export interface SymbolLocation {
	/** 行号（1 起始） */
	line: number;
	/** 列号（0 起始） */
	character: number;
}

/** 符号位置解析入参 */
export interface ResolveSymbolPositionInput {
	/** 目标文件绝对路径 */
	filePath: string;
	/** 符号规格（name 或 name#N） */
	symbolSpec: string;
	/** 已指定的行号（1 起始；缺省时按整文件查找） */
	line?: number;
}

/** 解析 `name` / `name#N` 规格 */
export function parseSymbolSpec(spec: string): ParsedSymbolSpec {
	const match = spec.match(/^(.+)#(\d+)$/);
	if (!match) {
		return { symbol: spec, occurrence: 1 };
	}
	const occurrence = Math.max(1, Number.parseInt(match[2] ?? '1', 10));
	return { symbol: match[1] ?? spec, occurrence };
}

/** 首个非空白列（0 起始） */
function firstNonWhitespaceColumn(lineText: string): number {
	const match = lineText.match(/\S/);
	return match?.index ?? 0;
}

/** 收集一行内符号的匹配列（整词命中时校验前后字符） */
function findSymbolMatchIndexes(lineText: string, symbol: string, caseInsensitive = false): number[] {
	if (symbol.length === 0) {
		return [];
	}
	const haystack = caseInsensitive ? lineText.toLowerCase() : lineText;
	const needle = caseInsensitive ? symbol.toLowerCase() : symbol;
	const requireWordBoundary = BARE_IDENTIFIER_RE.test(symbol);
	const indexes: number[] = [];
	let fromIndex = 0;
	while (fromIndex <= haystack.length - needle.length) {
		const matchIndex = haystack.indexOf(needle, fromIndex);
		if (matchIndex === -1) {
			break;
		}
		if (requireWordBoundary) {
			const before = matchIndex > 0 ? haystack[matchIndex - 1] : '';
			const afterIdx = matchIndex + needle.length;
			const after = afterIdx < haystack.length ? haystack[afterIdx] : '';
			if (IDENTIFIER_CHAR_RE.test(before ?? '') || IDENTIFIER_CHAR_RE.test(after ?? '')) {
				fromIndex = matchIndex + 1;
				continue;
			}
		}
		indexes.push(matchIndex);
		fromIndex = matchIndex + needle.length;
	}
	return indexes;
}

/** 读取文件文本；缺失时给出明确错误 */
async function readFileText(filePath: string): Promise<string> {
	try {
		return await fs.readFile(filePath, 'utf8');
	} catch (error) {
		const code = (error as { code?: string } | null)?.code;
		if (code === 'ENOENT' || code === 'ENOTDIR') {
			throw new Error(`File not found: ${filePath}`);
		}
		throw error;
	}
}

/** 定位符号在文件中的首次或第 N 次整词出现 */
export async function findSymbolInFile(filePath: string, symbolSpec: string): Promise<SymbolLocation> {
	const { symbol, occurrence } = parseSymbolSpec(symbolSpec);
	const fileText = await readFileText(filePath);
	const lines = fileText.split(/\r?\n/);
	for (const caseInsensitive of [false, true]) {
		let seen = 0;
		for (let index = 0; index < lines.length; index++) {
			for (const character of findSymbolMatchIndexes(lines[index] ?? '', symbol, caseInsensitive)) {
				seen++;
				if (seen === occurrence) {
					return { line: index + 1, character };
				}
			}
		}
		if (seen > 0) {
			throw new Error(`Symbol "${symbol}" occurrence ${occurrence} is out of bounds in ${filePath} (found ${seen})`);
		}
	}
	throw new Error(`Symbol "${symbol}" not found in ${filePath}`);
}

/** 解析指定行内符号的列（0 起始）；无符号时回落首个非空白列 */
export async function resolveSymbolColumn(filePath: string, line: number, symbolSpec?: string): Promise<number> {
	const lineNumber = Math.max(1, line);
	const fileText = await readFileText(filePath);
	const targetLine = fileText.split(/\r?\n/)[lineNumber - 1] ?? '';
	if (!symbolSpec) {
		return firstNonWhitespaceColumn(targetLine);
	}
	const { symbol, occurrence } = parseSymbolSpec(symbolSpec);
	const exactIndexes = findSymbolMatchIndexes(targetLine, symbol);
	const indexes = exactIndexes.length > 0 ? exactIndexes : findSymbolMatchIndexes(targetLine, symbol, true);
	if (indexes.length === 0) {
		throw new Error(`Symbol "${symbol}" not found on line ${lineNumber}`);
	}
	if (occurrence > indexes.length) {
		throw new Error(
			`Symbol "${symbol}" occurrence ${occurrence} is out of bounds on line ${lineNumber} (found ${indexes.length})`
		);
	}
	return indexes[occurrence - 1] ?? 0;
}

/** 解析查询位置（行与列均 1 起始）；供脚本化查询直接消费 */
export async function resolveSymbolPosition(input: ResolveSymbolPositionInput): Promise<{ line: number; character: number }> {
	if (input.line === undefined) {
		const located = await findSymbolInFile(input.filePath, input.symbolSpec);
		return { line: located.line, character: located.character + 1 };
	}
	const character = await resolveSymbolColumn(input.filePath, input.line, input.symbolSpec);
	return { line: Math.max(1, input.line), character: character + 1 };
}

/** 数字符号种类 → 简短标签 */
function symbolKindLabel(kind: number | undefined): string {
	switch (kind) {
		case 5:
			return 'class';
		case 6:
			return 'method';
		case 7:
			return 'property';
		case 8:
			return 'field';
		case 10:
			return 'enum';
		case 11:
			return 'interface';
		case 12:
			return 'function';
		case 13:
			return 'variable';
		case 14:
			return 'constant';
		default:
			return 'symbol';
	}
}

/** 格式化单个文档符号（行号 1 起始） */
function formatDocumentSymbol(symbol: DocumentSymbol): string {
	const line = (symbol.selectionRange?.start?.line ?? symbol.range?.start?.line ?? 0) + 1;
	return `${symbolKindLabel(symbol.kind)} ${symbol.name} @ line ${line}`;
}

/** 匹配名称的文档符号（大小写不敏感），嵌套符号标注容器路径 */
export function formatMatchingDocumentSymbols(symbols: readonly DocumentSymbol[], query: string): string[] {
	const needle = query.trim().toLowerCase();
	if (!needle) {
		return [];
	}
	const lines: string[] = [];
	const visit = (symbol: DocumentSymbol, containers: string[]): void => {
		if (symbol.name.toLowerCase().includes(needle)) {
			const head = formatDocumentSymbol(symbol);
			lines.push(containers.length > 0 ? `${head} (in ${containers.join('.')})` : head);
			return;
		}
		for (const child of symbol.children ?? []) {
			visit(child, [...containers, symbol.name]);
		}
	};
	for (const symbol of symbols) {
		visit(symbol, []);
	}
	return lines;
}
