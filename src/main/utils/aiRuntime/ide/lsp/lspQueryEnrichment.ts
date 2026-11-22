/**
 * lspQueryEnrichment — 通用 LSP 查询的符号定位与完整性提示。
 *
 * 查询前把 symbol 规格换算为行列；查询后按文本核对位置完整性。
 * 完整性检查仅产出提示，任何失败都静默降级，不影响查询结果本身。
 */
import {
	locationsNotMentioning,
	missingOccurrencesNote,
	type CompletenessLocation,
} from './lspCompleteness';
import {
	formatMatchingDocumentSymbols,
	parseSymbolSpec,
	resolveSymbolPosition,
} from './lspSymbolLookup';
import type { DocumentSymbol } from 'vscode-languageserver-protocol';
import type { LspQueryKind } from './lspQueryTypes';

/** 需要位置参数的查询动作 */
const POSITION_KINDS: ReadonlySet<LspQueryKind> = new Set([
	'completion',
	'hover',
	'definition',
	'typeDefinition',
	'implementation',
	'references',
	'rename',
	'codeAction',
	'formatting',
]);

/** 返回位置集合的查询动作（完整性提示适用） */
const LOCATION_KINDS: ReadonlySet<LspQueryKind> = new Set([
	'definition',
	'typeDefinition',
	'implementation',
	'references',
]);

/** 判断动作是否需要位置参数 */
export function needsQueryPosition(kind: LspQueryKind): boolean {
	return POSITION_KINDS.has(kind);
}

/** 查询位置准备结果 */
export interface PreparedQueryPosition {
	/** 行号（1 起始） */
	line: number;
	/** 列号（1 起始） */
	character: number;
	/** 符号名（命中 symbol 规格时） */
	symbolName?: string;
	/** 定位失败信息 */
	failure?: { error: 'symbol-not-found' | 'symbol-lookup-failed'; message: string };
}

/** 查询前准备位置：有 symbol 时换算行列，无则沿用入参 */
export async function prepareQueryPosition(input: {
	/** 查询动作 */
	kind: LspQueryKind;
	/** 目标文件绝对路径 */
	filePath: string;
	/** 符号规格 */
	symbolSpec: string;
	/** 原始行号入参 */
	rawLine: unknown;
	/** 缺省行号（1 起始） */
	fallbackLine: number;
	/** 缺省列号（1 起始） */
	fallbackCharacter: number;
}): Promise<PreparedQueryPosition> {
	if (!input.symbolSpec || !needsQueryPosition(input.kind)) {
		return { line: input.fallbackLine, character: input.fallbackCharacter };
	}
	const hasLine = input.rawLine !== undefined && input.rawLine !== null && Number(input.rawLine) > 0;
	const located = await resolveSymbolQueryPosition({
		filePath: input.filePath,
		symbolSpec: input.symbolSpec,
		...(hasLine ? { line: Math.max(1, Math.floor(Number(input.rawLine))) } : {}),
	});
	if (!located.ok) {
		return {
			line: input.fallbackLine,
			character: input.fallbackCharacter,
			failure: { error: located.error, message: located.message },
		};
	}
	return { line: located.line, character: located.character, symbolName: symbolNameOf(input.symbolSpec) };
}

/** 查询响应附加字段 */
export interface QueryExtras {
	/** 文件内符号匹配行 */
	matches?: string[];
	/** 完整性提示 */
	notes?: string[];
}

/** 生成查询响应附加字段（不修改原结果） */
export async function buildQueryExtras(input: {
	/** 查询动作 */
	kind: LspQueryKind;
	/** 符号名（含 #N 时已剥离） */
	symbolName?: string;
	/** 文件内符号过滤文本 */
	queryText: string;
	/** 工作区根 */
	root: string;
	/** 被查询文件绝对路径 */
	filePath: string;
	/** 服务器返回结果 */
	result: unknown;
}): Promise<QueryExtras> {
	const extras: QueryExtras = {};
	if (input.kind === 'documentSymbol' && input.queryText) {
		extras.matches = documentSymbolMatches(input.result, input.queryText);
	}
	if (input.symbolName) {
		const notes = await locationCompletenessNotes({
			symbolName: input.symbolName,
			root: input.root,
			filePath: input.filePath,
			result: input.result,
			kind: input.kind,
		});
		if (notes.length > 0) {
			extras.notes = notes;
		}
	}
	return extras;
}

/** 解析 symbol 查询位置；失败返回可读错误而不抛出 */
async function resolveSymbolQueryPosition(input: {
	/** 目标文件绝对路径 */
	filePath: string;
	/** 符号规格 */
	symbolSpec: string;
	/** 已指定行号（1 起始） */
	line?: number;
}): Promise<
	| { ok: true; line: number; character: number }
	| { ok: false; error: 'symbol-not-found' | 'symbol-lookup-failed'; message: string }
> {
	try {
		const located: { line: number; character: number } = await resolveSymbolPosition(input);
		return { ok: true, line: located.line, character: located.character };
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		const notFound = /not found|out of bounds/i.test(message);
		return { ok: false, error: notFound ? 'symbol-not-found' : 'symbol-lookup-failed', message };
	}
}

/** 从协议结果中提取位置（兼容 Location 与 LocationLink） */
export function toCompletenessLocations(result: unknown): CompletenessLocation[] {
	const entries = Array.isArray(result) ? result : result ? [result] : [];
	const locations: CompletenessLocation[] = [];
	for (const entry of entries) {
		if (!entry || typeof entry !== 'object') {
			continue;
		}
		const record = entry as Record<string, unknown>;
		const uri =
			typeof record.targetUri === 'string'
				? record.targetUri
				: typeof record.uri === 'string'
					? record.uri
					: '';
		const range = record.targetSelectionRange ?? record.targetRange ?? record.range;
		if (!uri || !range || typeof range !== 'object') {
			continue;
		}
		const start = (range as { start?: { line?: unknown } }).start;
		const end = (range as { end?: { line?: unknown } }).end;
		const startLine = typeof start?.line === 'number' ? start.line : 0;
		const endLine = typeof end?.line === 'number' ? end.line : startLine;
		locations.push({ uri, startLine, endLine });
	}
	return locations;
}

/** 位置查询的文本完整性提示（失败时返回空数组） */
export async function locationCompletenessNotes(input: {
	/** 符号名（不含 #N） */
	symbolName: string;
	/** 工作区根 */
	root: string;
	/** 被查询文件绝对路径 */
	filePath: string;
	/** 服务器返回结果 */
	result: unknown;
	/** 查询动作 */
	kind: LspQueryKind;
}): Promise<string[]> {
	if (!LOCATION_KINDS.has(input.kind)) {
		return [];
	}
	const locations = toCompletenessLocations(input.result);
	if (locations.length === 0) {
		return [];
	}
	const notes: string[] = [];
	try {
		const misses = await locationsNotMentioning(locations, input.symbolName);
		if (misses.length > 0) {
			const examples = misses
				.slice(0, 3)
				.map((miss) => `${miss.uri}:${miss.startLine + 1}`)
				.join(', ');
			notes.push(`⚠ ${misses.length} location(s) do not mention ${input.symbolName} (${examples})`);
		}
	} catch {
		// info 行文本读取失败仅跳过该项提示
	}
	try {
		const note = await missingOccurrencesNote({
			name: input.symbolName,
			root: input.root,
			filePath: input.filePath,
			locations,
			cwd: input.root,
		});
		if (note) {
			notes.push(note);
		}
	} catch {
		// info 文本扫描失败仅跳过该项提示
	}
	return notes;
}

/** 文档符号查询的匹配行（仅处理带层级信息的结果） */
export function documentSymbolMatches(result: unknown, query: string): string[] {
	if (!Array.isArray(result) || query.trim().length === 0) {
		return [];
	}
	const tree = result.filter(
		(entry): entry is DocumentSymbol => !!entry && typeof entry === 'object' && 'selectionRange' in entry
	);
	return formatMatchingDocumentSymbols(tree, query);
}

/** 取符号规格中的名称（去掉 #N 后缀） */
export function symbolNameOf(symbolSpec: string): string {
	return parseSymbolSpec(symbolSpec).symbol;
}
