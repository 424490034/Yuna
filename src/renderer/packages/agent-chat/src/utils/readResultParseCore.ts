/**
 * read 结果解析底层纯函数：编号行、路径扩展名、contentType 与图片尺寸。
 * 只做文本/字段读取，不依赖 React 与任何 IO。
 */

import { workspaceTitleOf } from '@deepseek-ai/dsh-util-workspace-path';

/** 结果行最小结构（与 ActivityResultLine 结构兼容） */
export interface ReadResultLineLike {
	/** 原始文本行 */
	text: string;
	/** 行号（编号代码行存在） */
	lineNo?: number;
	/** 去掉行号后的行内容 */
	matchText?: string;
}

/** Markdown 扩展名匹配 */
const MARKDOWN_EXTENSION_RE = /\.(?:md|markdown|mdx)$/i;

/** 图片扩展名匹配 */
const IMAGE_EXTENSION_RE = /\.(?:png|jpe?g|gif|webp|bmp|svg|heic|heif|avif)$/i;

/** PDF 页码后缀匹配 */
const PAGE_SUFFIX_RE = /:page-\d+$/i;

/** read 结果 hashline 头（真实路径与内容摘要，不属于正文） */
const READ_RESULT_HASH_HEADER_RE = /^\[[^\]\r\n]+#[0-9A-Za-z]+\]$/;

/** 解析编号代码行：兼容 "123|content" 与 "123:content"，空行也保留 */
export function parseNumberedReadLines(result: string): ReadResultLineLike[] {
	if (!result) {
		return [];
	}
	return result.split('\n').map((line) => {
		const match = line.match(/^\s*(\d+)[|:]([^\r\n]*)\r?$/);
		if (match) {
			return { text: line, lineNo: parseInt(match[1]!, 10), matchText: match[2] };
		}
		return { text: line };
	});
}

/** 归一化 contentType：去掉参数并转小写 */
export function normalizeContentType(value: string | undefined): string {
	if (!value) {
		return '';
	}
	return value.split(';')[0]?.trim().toLowerCase() ?? '';
}

/** 读取正整数，非正/非法返回 undefined */
export function readPositiveInt(value: number | undefined): number | undefined {
	return typeof value === 'number' && Number.isFinite(value) && value > 0
		? Math.trunc(value)
		: undefined;
}

/** 取路径末段作为展示名 */
export function basename(filePath: string): string {
	const normalized = filePath.replace(/\\/g, '/');
	return workspaceTitleOf(normalized) || normalized;
}

/** 去掉 PDF 页码后缀，得到真实文件路径 */
export function stripPageSuffix(filePath: string): string {
	return filePath.replace(PAGE_SUFFIX_RE, '');
}

/** 是否为 Markdown 目标路径 */
export function isMarkdownPath(filePath: string): boolean {
	return MARKDOWN_EXTENSION_RE.test(stripPageSuffix(filePath));
}

/** 是否为图片目标路径 */
export function isImagePath(filePath: string): boolean {
	return IMAGE_EXTENSION_RE.test(stripPageSuffix(filePath));
}

/** 从结果文本中提取宽高（仅真实文本命中时返回） */
export function parseDimensionsFromText(
	text: string,
): { width: number; height: number } | undefined {
	const named = /width\s*[:=]\s*(\d{1,6})[\s\S]{0,32}?height\s*[:=]\s*(\d{1,6})/i.exec(text);
	if (named) {
		const width = parseInt(named[1]!, 10);
		const height = parseInt(named[2]!, 10);
		if (width > 0 && height > 0) {
			return { width, height };
		}
	}
	const pair = /(?:^|\D)(\d{1,6})\s*[x×]\s*(\d{1,6})(?:\D|$)/.exec(text);
	if (pair) {
		const width = parseInt(pair[1]!, 10);
		const height = parseInt(pair[2]!, 10);
		if (width > 0 && height > 0) {
			return { width, height };
		}
	}
	return undefined;
}

/** 拼接 read 结果可读文本（编号行取 matchText，hashline 头剔除） */
export function joinReadableText(lines: readonly ReadResultLineLike[]): string {
	return lines
		.filter(
			(line) =>
				line.lineNo !== undefined ||
				!READ_RESULT_HASH_HEADER_RE.test(line.text.trim()),
		)
		.map((line) => (line.lineNo !== undefined ? (line.matchText ?? '') : line.text))
		.join('\n');
}

/** 解析图片宽高：显式字段优先，其次解析结果文本 */
export function resolveReadDimensions(input: {
	width?: number;
	height?: number;
	lines: readonly ReadResultLineLike[];
	rawResult?: string;
}): { width?: number; height?: number } {
	const width = readPositiveInt(input.width);
	const height = readPositiveInt(input.height);
	if (width !== undefined && height !== undefined) {
		return { width, height };
	}
	const text = input.rawResult ?? joinReadableText(input.lines);
	const parsed = parseDimensionsFromText(text);
	if (parsed) {
		return parsed;
	}
	return {
		...(width !== undefined ? { width } : {}),
		...(height !== undefined ? { height } : {}),
	};
}
