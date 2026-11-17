/**
 * urlReadSelectorCore — URL 读取选择器的解析与正文切片（无 IO）
 *
 * 支持 `:raw`、`:N`、`:N-M`、`:N+M`、`:N-`、`:N,M`、`:-N`、`:tail`、`:tail-N`，
 * 以及 `:raw` 与行范围的组合（如 `:raw:10-20`）。
 */

/** 单段行范围（endLine 缺省表示直到末尾） */
export interface UrlLineRange {
	startLine: number;
	endLine?: number;
}

/** URL 读取选择器 */
export type UrlReadSelector =
	| { kind: 'none' }
	| { kind: 'raw' }
	| { kind: 'lines'; ranges: UrlLineRange[]; raw: boolean }
	| { kind: 'tail'; count: number; raw: boolean };

/** 解析结果：URL 主体 + 选择器 */
export interface ParsedUrlReadTarget {
	url: string;
	selector: UrlReadSelector;
}

/** `:tail` 未给行数时的默认尾部行数 */
export const DEFAULT_URL_TAIL_LINES = 200;

/** 选择器切片段成功率上限（防异常输入） */
const MAX_URL_SELECTOR_CHARS = 128;

/** 是否形似行范围片段（含裸行号/区间/计数） */
function isRangeChunk(chunk: string): boolean {
	return /^\d+(?:\.\.|-|\+)?\d*$/.test(chunk) || /^-?\d+$/.test(chunk);
}

/** 是否形似选择器词元 */
function isSelectorToken(token: string): boolean {
	const lower = token.toLowerCase();
	if (lower === 'raw' || lower === 'tail') {
		return true;
	}
	if (/^tail-\d+$/.test(lower)) {
		return true;
	}
	return token.split(',').every((chunk) => isRangeChunk(chunk));
}

/** 解析单个行范围片段（裸行号语义由 bareSingle 决定） */
function parseRangeChunk(chunk: string, bareSingle: boolean): UrlLineRange | undefined {
	const count = /^(\d+)\+(\d+)$/.exec(chunk);
	if (count) {
		const startLine = Number(count[1]);
		const length = Number(count[2]);
		if (startLine < 1 || length < 1) {
			return undefined;
		}
		return { startLine, endLine: startLine + length - 1 };
	}
	const range = /^(\d+)(?:\.\.|-)?(\d+)?$/.exec(chunk);
	if (!range) {
		return undefined;
	}
	const startLine = Number(range[1]);
	if (startLine < 1) {
		return undefined;
	}
	if (range[2] !== undefined) {
		const endLine = Number(range[2]);
		return endLine >= startLine ? { startLine, endLine } : undefined;
	}
	// 裸行号：`:50` 表示从 50 行到末尾；逗号列表或 raw 模式下表示单行
	return bareSingle ? { startLine, endLine: startLine } : { startLine };
}

/** 合并重叠/相邻行范围，开区间吸收后续范围 */
function mergeRanges(ranges: readonly UrlLineRange[]): UrlLineRange[] {
	const sorted = [...ranges].sort((a, b) => a.startLine - b.startLine);
	const merged: UrlLineRange[] = [];
	for (const current of sorted) {
		const last = merged[merged.length - 1];
		if (!last) {
			merged.push({ ...current });
			continue;
		}
		if (last.endLine === undefined) {
			break;
		}
		if (current.startLine <= last.endLine + 1) {
			if (current.endLine === undefined || current.endLine > last.endLine) {
				last.endLine = current.endLine;
			}
			continue;
		}
		merged.push({ ...current });
	}
	return merged;
}

/** 解析选择器词元序列 */
function parseSelectorTokens(tokens: readonly string[]): UrlReadSelector | undefined {
	let raw = false;
	let tailCount: number | undefined;
	const ranges: UrlLineRange[] = [];
	for (const token of tokens) {
		const lower = token.toLowerCase();
		if (lower === 'raw') {
			raw = true;
			continue;
		}
		if (lower === 'tail') {
			tailCount = DEFAULT_URL_TAIL_LINES;
			continue;
		}
		const tailMatch = /^tail-(\d+)$/.exec(lower);
		if (tailMatch) {
			tailCount = Number(tailMatch[1]);
			continue;
		}
		const tailShorthand = /^-(\d+)$/.exec(token);
		if (tailShorthand) {
			tailCount = Number(tailShorthand[1]);
			continue;
		}
		const chunks = token.split(',');
		for (const chunk of chunks) {
			const range = parseRangeChunk(chunk, raw || chunks.length > 1);
			if (!range) {
				return undefined;
			}
			ranges.push(range);
		}
	}
	if (tailCount !== undefined) {
		return tailCount > 0 ? { kind: 'tail', count: tailCount, raw } : undefined;
	}
	if (ranges.length > 0) {
		return { kind: 'lines', ranges: mergeRanges(ranges), raw };
	}
	return raw ? { kind: 'raw' } : undefined;
}

/** 计算 authority 结束位置（首个路径/查询/片段起点；缺失则为串尾） */
function findAuthorityEnd(value: string, start: number): number {
	for (let index = start; index < value.length; index += 1) {
		const char = value[index];
		if (char === '/' || char === '?' || char === '#') {
			return index;
		}
	}
	return value.length;
}

/**
 * 解析 URL 及其尾部选择器。
 * 仅对显式带 scheme 的 URL 识别选择器，且只在 authority 之后（路径/查询起点）
 * 查找选择器冒号，避免把 `host:port`（含 IPv6）误读成行号。
 */
export function parseUrlReadTarget(input: string): ParsedUrlReadTarget | null {
	const rawInput = input.trim();
	if (!rawInput) {
		return null;
	}
	const schemeAt = rawInput.indexOf('://');
	if (schemeAt < 0) {
		return { url: rawInput, selector: { kind: 'none' } };
	}
	// 冒号仅在 authority 之后才可能是选择器起点：端口/IPv6 冒号全部落在 authority 内
	const selectorStart = findAuthorityEnd(rawInput, schemeAt + 3);
	// 从左向右尝试：最靠前的「全部词元都形似选择器」的冒号即选择器起点，
	// 从而把 `:raw:10-20` / `:10-20:raw` 作为一个整体解析。
	for (let index = selectorStart; index < rawInput.length; index += 1) {
		if (rawInput[index] !== ':') {
			continue;
		}
		const suffix = rawInput.slice(index + 1);
		if (!suffix || suffix.length > MAX_URL_SELECTOR_CHARS) {
			continue;
		}
		const tokens = suffix.split(':').filter(Boolean);
		if (tokens.length === 0 || !tokens.every(isSelectorToken)) {
			continue;
		}
		const selector = parseSelectorTokens(tokens);
		if (!selector) {
			continue;
		}
		const url = rawInput.slice(0, index);
		if (!url || url.endsWith('://')) {
			continue;
		}
		return { url, selector };
	}
	return { url: rawInput, selector: { kind: 'none' } };
}

/** 按 CRLF/LF 切分为行（去掉末尾换行留下的空行） */
function splitBodyLines(body: string): string[] {
	const lines = body.split(/\r?\n/);
	if (lines.length > 0 && lines[lines.length - 1] === '') {
		lines.pop();
	}
	return lines;
}

/** 按选择器切分正文；none/raw 原样返回 */
export function sliceUrlBody(
	body: string,
	selector: UrlReadSelector,
): { text: string; selectedLines: number } {
	if (selector.kind === 'none' || selector.kind === 'raw') {
		return { text: body, selectedLines: splitBodyLines(body).length };
	}
	const lines = splitBodyLines(body);
	if (selector.kind === 'tail') {
		const start = Math.max(0, lines.length - selector.count);
		return { text: lines.slice(start).join('\n'), selectedLines: lines.length - start };
	}
	const picked: string[] = [];
	for (const range of selector.ranges) {
		const start = Math.max(1, range.startLine);
		const end = Math.min(lines.length, range.endLine ?? lines.length);
		for (let line = start; line <= end; line += 1) {
			picked.push(lines[line - 1] ?? '');
		}
	}
	return { text: picked.join('\n'), selectedLines: picked.length };
}
