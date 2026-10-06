/**
 * lspProtocolMapping — LSP 协议载荷与 Monaco 编辑器模型的换算。
 *
 * 位置口径差异：LSP 为 0 起始（line / character），Monaco 为 1 起始（lineNumber / column）。
 * 换算集中在本模块，避免各 provider 各自加减一造成光标错位与区间偏移。
 */
/** LSP 位置（行、字符均 0 起始） */
export interface LspPosition {
	line: number;
	character: number;
}

/** LSP 区间（两端点均为 0 起始位置） */
export interface LspRange {
	start: LspPosition;
	end: LspPosition;
}

/** LSP 位置对象（uri + 区间） */
export interface LspLocation {
	uri: string;
	range: LspRange;
}

/** Monaco 位置（行、列均 1 起始） */
export interface MonacoPosition {
	lineNumber: number;
	column: number;
}

/** Monaco 区间（行、列均 1 起始） */
export interface MonacoRange {
	startLineNumber: number;
	startColumn: number;
	endLineNumber: number;
	endColumn: number;
}

/** 悬停文档的可解析形态：纯文本、Markdown 内容对象、或带语言标识的代码块 */
type MarkupChunk = string | { value: string; language?: string };

/** 悬停文档输入（单块或块数组） */
type MarkupInput = MarkupChunk | MarkupChunk[];

/** LSP 位置 → Monaco 位置 */
export function toMonacoPosition(position: LspPosition): MonacoPosition {
	return { lineNumber: position.line + 1, column: position.character + 1 };
}

/** Monaco 位置 → LSP 位置 */
export function toLspPosition(position: MonacoPosition): LspPosition {
	return { line: position.lineNumber - 1, character: position.column - 1 };
}

/** LSP 区间 → Monaco 区间 */
export function toMonacoRange(range: LspRange): MonacoRange {
	return {
		startLineNumber: range.start.line + 1,
		startColumn: range.start.character + 1,
		endLineNumber: range.end.line + 1,
		endColumn: range.end.character + 1,
	};
}

/** LSP 位置或区间 → Monaco 区间（位置按零宽区间处理，用于悬停等仅返回起点的场景） */
export function toMonacoRangeFromPositionOrRange(input: LspPosition | LspRange): MonacoRange {
	if ('start' in input) {
		return toMonacoRange(input);
	}
	const position = toMonacoPosition(input);
	return {
		startLineNumber: position.lineNumber,
		startColumn: position.column,
		endLineNumber: position.lineNumber,
		endColumn: position.column,
	};
}

/** LSP 文档内容 → Markdown 文本；空输入返回空串 */
export function markupToMarkdown(contents: MarkupInput | null | undefined): string {
	if (!contents) {
		return '';
	}
	if (typeof contents === 'string') {
		return contents;
	}
	if (Array.isArray(contents)) {
		return contents
			.map((chunk) => markupToMarkdown(chunk))
			.filter((text) => text.length > 0)
			.join('\n\n');
	}
	if (contents.language) {
		return `\`\`\`${contents.language}\n${contents.value}\n\`\`\``;
	}
	return contents.value;
}

/** LSP Location → Monaco 可用的 uri 与区间 */
export function toMonacoLocation(location: LspLocation): { uri: string; range: MonacoRange } {
	return { uri: location.uri, range: toMonacoRange(location.range) };
}
