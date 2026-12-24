/**
 * 会话代码块行号匹配：按逻辑行实际渲染高度撑开行号单元格。
 */

/** 逻辑行测量所需的最小矩形结构 */
export interface CodeLineRect {
	/** 矩形顶部坐标 */
	top: number;
	/** 矩形高度 */
	height: number;
}

/** 代码元素内的文本节点片段及其全局字符偏移 */
interface CodeTextSegment {
	/** 文本节点 */
	node: Text;
	/** 片段起始全局偏移 */
	start: number;
	/** 片段结束全局偏移（不含） */
	end: number;
}

/** 文本节点定位结果 */
interface TextOffsetLocation {
	/** 命中的文本节点片段 */
	segment: CodeTextSegment;
	/** 节点内局部偏移 */
	local: number;
}

/**
 * 统计一组矩形覆盖的视觉行数：按顶部坐标聚类去重，兼容同一视觉行被拆成多个内联片段。
 * @param rects 逻辑行渲染出的矩形集合
 * @returns 视觉行数，空集合返回 0
 */
export function countVisualLineRects(rects: readonly CodeLineRect[]): number {
	const tops: number[] = [];
	for (const rect of rects) {
		if (!(rect.height > 0)) {
			continue;
		}
		const top = Math.round(rect.top);
		if (!tops.some((item) => Math.abs(item - top) <= 1)) {
			tops.push(top);
		}
	}
	return tops.length;
}

/**
 * 收集代码元素内全部文本节点及其全局字符偏移。
 * @param codeEl 代码元素
 * @returns 按文档顺序排列的文本片段
 */
function collectCodeTextSegments(codeEl: Element): CodeTextSegment[] {
	const walker = document.createTreeWalker(codeEl, NodeFilter.SHOW_TEXT);
	const segments: CodeTextSegment[] = [];
	let offset = 0;
	let current = walker.nextNode();
	while (current) {
		if (current instanceof Text) {
			const length = current.data.length;
			segments.push({ node: current, start: offset, end: offset + length });
			offset += length;
		}
		current = walker.nextNode();
	}
	return segments;
}

/**
 * 扫描文本片段中的换行符，得到每个逻辑行的起始全局偏移。
 * @param segments 代码文本片段
 * @returns 逻辑行起始偏移数组
 */
function resolveLogicalLineStarts(segments: readonly CodeTextSegment[]): number[] {
	const starts = [0];
	for (const segment of segments) {
		const text = segment.node.data;
		for (let index = 0; index < text.length; index += 1) {
			if (text.charCodeAt(index) === 10) {
				starts.push(segment.start + index + 1);
			}
		}
	}
	return starts;
}

/**
 * 将全局字符偏移映射到具体文本节点与节点内偏移。
 * @param segments 代码文本片段
 * @param offset 全局字符偏移
 * @param inclusiveEnd 是否允许落在片段末尾
 * @returns 定位结果，无可用片段时返回 null
 */
function locateTextOffset(
	segments: readonly CodeTextSegment[],
	offset: number,
	inclusiveEnd: boolean,
): TextOffsetLocation | null {
	for (const segment of segments) {
		if (offset < segment.end || (inclusiveEnd && offset === segment.end)) {
			return { segment, local: offset - segment.start };
		}
	}
	const last = segments[segments.length - 1];
	if (!last) {
		return null;
	}
	return { segment: last, local: last.node.data.length };
}

/**
 * 读取首个逻辑行文本范围渲染出的矩形集合。
 * @param segments 代码文本片段
 * @param start 起始全局偏移
 * @param end 结束全局偏移（不含）
 * @returns 矩形集合，范围为空或测量失败时返回空数组
 */
function readRangeRects(
	segments: readonly CodeTextSegment[],
	start: number,
	end: number,
): CodeLineRect[] {
	if (end <= start) {
		return [];
	}
	const startLocation = locateTextOffset(segments, start, false);
	const endLocation = locateTextOffset(segments, end, true);
	if (!startLocation || !endLocation) {
		return [];
	}
	try {
		const range = document.createRange();
		range.setStart(startLocation.segment.node, startLocation.local);
		range.setEnd(endLocation.segment.node, endLocation.local);
		const rects = range.getClientRects();
		const result: CodeLineRect[] = [];
		for (let index = 0; index < rects.length; index += 1) {
			const rect = rects[index];
			result.push({ top: rect.top, height: rect.height });
		}
		return result;
	} catch {
		return [];
	}
}

/**
 * 按逻辑行测量实际渲染高度：折行时一个逻辑行返回多个视觉行高度之和。
 * @param codeEl 代码元素
 * @param lineCount 逻辑行数量
 * @returns 与逻辑行一一对应的高度数组，无法测量时返回空数组
 */
export function measureCodeLogicalLineHeights(codeEl: Element, lineCount: number): number[] {
	if (lineCount <= 0 || typeof document === 'undefined' || typeof window === 'undefined') {
		return [];
	}
	const style = window.getComputedStyle(codeEl);
	const lineHeight = Number.parseFloat(style.lineHeight);
	if (!Number.isFinite(lineHeight) || lineHeight <= 0) {
		return [];
	}
	const segments = collectCodeTextSegments(codeEl);
	if (segments.length === 0) {
		return [];
	}
	const starts = resolveLogicalLineStarts(segments);
	const totalLength = segments[segments.length - 1]?.end ?? 0;
	const heights: number[] = [];
	for (let index = 0; index < lineCount; index += 1) {
		const start = starts[index] ?? totalLength;
		const nextStart = starts[index + 1];
		const end = nextStart !== undefined ? Math.max(start, nextStart - 1) : totalLength;
		const rects = readRangeRects(segments, start, end);
		const visualLines = Math.max(1, countVisualLineRects(rects));
		heights.push(visualLines * lineHeight);
	}
	return heights;
}

/**
 * 读取代码元素的字号与行高（px）：行号单元格沿用同一组数值排版，
 * 行高一致时每个行号与对应代码行落在同一水平位置。
 * @param codeEl 代码元素
 * @returns 字号与行高，无法解析时返回 null
 */
export function measureCodeGutterMetrics(codeEl: Element): { fontSize: number; lineHeight: number } | null {
	if (typeof window === 'undefined') {
		return null;
	}
	const style = window.getComputedStyle(codeEl);
	const fontSize = Number.parseFloat(style.fontSize);
	const lineHeight = Number.parseFloat(style.lineHeight);
	if (!Number.isFinite(fontSize) || fontSize <= 0) {
		return null;
	}
	if (!Number.isFinite(lineHeight) || lineHeight <= 0) {
		return null;
	}
	return { fontSize, lineHeight };
}

/**
 * 将代码字号与行高写入行号容器：不换行时单元格没有显式高度，
 * 只有行高与代码一致才不会逐行累积漂移。
 * @param gutter 行号容器
 * @param metrics 字号与行高，null 表示恢复样式默认值
 */
export function applyGutterMetrics(
	gutter: Element,
	metrics: { fontSize: number; lineHeight: number } | null,
): void {
	if (!(gutter instanceof HTMLElement)) {
		return;
	}
	if (!metrics) {
		gutter.style.removeProperty('--ref-md-code-gutter-font-size');
		gutter.style.removeProperty('--ref-md-code-gutter-line-height');
		return;
	}
	gutter.style.setProperty('--ref-md-code-gutter-font-size', `${metrics.fontSize}px`);
	gutter.style.setProperty('--ref-md-code-gutter-line-height', `${metrics.lineHeight}px`);
}

/**
 * 将逻辑行高度写入行号单元格，空数组表示恢复自然行高。
 * @param gutter 行号容器
 * @param heights 逻辑行高度数组
 */
export function applyGutterLineHeights(gutter: Element, heights: readonly number[]): void {
	const cells = gutter.children;
	for (let index = 0; index < cells.length; index += 1) {
		const cell = cells[index];
		if (!(cell instanceof HTMLElement)) {
			continue;
		}
		const height = heights[index];
		if (typeof height === 'number' && Number.isFinite(height) && height > 0) {
			cell.style.setProperty('--ref-md-code-line-height', `${height}px`);
		} else {
			cell.style.removeProperty('--ref-md-code-line-height');
		}
	}
}
