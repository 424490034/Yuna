/**
 * read 结果分流纯核心：按 contentType、目标扩展名与媒体字段判定 Markdown、图片或编号代码。
 * 只消费调用方已持有的真实字段；关键字段缺失时回退编号代码，不臆造内容。
 */

import {
	basename,
	isImagePath,
	isMarkdownPath,
	joinReadableText,
	normalizeContentType,
	parseNumberedReadLines,
	resolveReadDimensions,
	stripPageSuffix,
	type ReadResultLineLike,
} from './readResultParseCore';

/** read 结果渲染类别 */
export type ReadResultViewKind = 'markdown' | 'image' | 'code';

/** 图片展示元信息 */
export interface ReadResultImageMeta {
	/** 展示用文件名 */
	fileName: string;
	/** 图片显示宽（真实字段存在时提供） */
	width?: number;
	/** 图片显示高（真实字段存在时提供） */
	height?: number;
}

/** read 结果视图 */
export interface ReadResultView {
	/** 分流类别 */
	kind: ReadResultViewKind;
	/** Markdown 原文（仅 markdown 类别提供） */
	markdownText?: string;
	/** 图片元信息（仅 image 类别提供） */
	image?: ReadResultImageMeta;
	/** 结果行（code 类别原样保留） */
	lines: ReadResultLineLike[];
	/** 是否命中真实 contentType 字段 */
	hasContentType: boolean;
}

/** 分流输入：字段均可缺失，缺失即走回退 */
export interface ReadResultViewInput {
	/** read 目标路径（工具参数或跳转链接提供） */
	path?: string;
	/** 真实结果 contentType（text/markdown、image/png 等） */
	contentType?: string;
	/** 编号代码行 */
	lines?: readonly ReadResultLineLike[];
	/** 原始结果文本（无行数组时据此解析） */
	rawResult?: string;
	/** 图片真实来源路径 */
	mediaPath?: string;
	/** 结果展示目标 */
	displayTargets?: readonly string[];
	/** 真实图片宽（结果字段存在时） */
	width?: number;
	/** 真实图片高（结果字段存在时） */
	height?: number;
}

/** read 工具名集合 */
const READ_TOOL_NAMES: ReadonlySet<string> = new Set(['read', 'Read', 'read_file']);

/** 判断是否为 read 工具 */
export function isReadToolName(name: string): boolean {
	return READ_TOOL_NAMES.has(name);
}

/** 从候选字段中取首个非空字符串 */
function firstNonEmpty(values: readonly (string | undefined)[]): string | undefined {
	for (const value of values) {
		const trimmed = value?.trim();
		if (trimmed) {
			return trimmed;
		}
	}
	return undefined;
}

/** 从媒体字段与目标路径中挑选可展示的图片目标 */
function resolveImageTarget(input: ReadResultViewInput): string | undefined {
	const candidates: Array<string | undefined> = [input.mediaPath, input.path];
	for (const target of input.displayTargets ?? []) {
		candidates.push(target);
	}
	for (const candidate of candidates) {
		const trimmed = candidate?.trim();
		if (trimmed && isImagePath(trimmed)) {
			return trimmed;
		}
	}
	return undefined;
}

/** 判断 contentType 是否声明 Markdown */
function isMarkdownContentType(contentType: string): boolean {
	return contentType.includes('markdown');
}

/** 判断 contentType 是否声明图片 */
function isImageContentType(contentType: string): boolean {
	return contentType.startsWith('image/');
}

/** 生成 Markdown 视图 */
function buildMarkdownView(
	lines: ReadResultLineLike[],
	hasContentType: boolean,
): ReadResultView {
	return {
		kind: 'markdown',
		markdownText: joinReadableText(lines),
		lines,
		hasContentType,
	};
}

/** 生成图片视图 */
function buildImageView(
	target: string,
	input: ReadResultViewInput,
	lines: ReadResultLineLike[],
	hasContentType: boolean,
): ReadResultView {
	const dimensions = resolveReadDimensions({
		...(input.width !== undefined ? { width: input.width } : {}),
		...(input.height !== undefined ? { height: input.height } : {}),
		lines,
		...(input.rawResult !== undefined ? { rawResult: input.rawResult } : {}),
	});
	return {
		kind: 'image',
		image: {
			fileName: basename(stripPageSuffix(target)),
			...dimensions,
		},
		lines,
		hasContentType,
	};
}

/** 生成编号代码视图（回退） */
function buildCodeView(lines: ReadResultLineLike[], hasContentType: boolean): ReadResultView {
	return { kind: 'code', lines, hasContentType };
}

/**
 * 解析 read 结果视图。
 * 优先级：真实 contentType > 媒体字段/扩展名；任一关键解析失败回退编号代码。
 */
export function resolveReadResultView(input: ReadResultViewInput): ReadResultView {
	const lines = input.lines ? [...input.lines] : parseNumberedReadLines(input.rawResult ?? '');
	const contentType = normalizeContentType(input.contentType);
	const hasContentType = contentType.length > 0;
	const contentTypeImage = hasContentType && isImageContentType(contentType);
	const hasMediaFields =
		Boolean(firstNonEmpty([input.mediaPath])) ||
		(input.displayTargets ?? []).some((target) => target.trim().length > 0);
	const inferredImage =
		!hasContentType && (hasMediaFields || Boolean(input.path && isImagePath(input.path)));

	if (contentTypeImage || inferredImage) {
		const target = resolveImageTarget(input);
		if (target) {
			return buildImageView(target, input, lines, hasContentType);
		}
		if (contentTypeImage) {
			return buildCodeView(lines, hasContentType);
		}
	}

	if (hasContentType) {
		if (isMarkdownContentType(contentType)) {
			return buildMarkdownView(lines, hasContentType);
		}
		return buildCodeView(lines, hasContentType);
	}

	if (input.path && isMarkdownPath(input.path)) {
		return buildMarkdownView(lines, hasContentType);
	}

	return buildCodeView(lines, hasContentType);
}
