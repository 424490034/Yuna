/**
 * searchResultFormat — 搜索结果的行内展示与剪贴板文本格式化（纯函数，无副作用）。
 *
 * 三处展示细节：
 * - 多行匹配（跨行正则）在行号列追加 `+N` 标记，且行号列在该情况下强制可见；
 * - 复制命中行用 `行,列: 内容` 格式（列由 rg 的字节偏移换算，兼容多字节字符）；
 * - hover 预览展示替换后的整行内容。
 */

/** 行内匹配区间（与 useContentSearch.ContentSearchMatch 一致） */
export interface SearchMatchLike {
	/** 1-based 起始行 */
	line: number;
	/** 1-based 结束行（多行匹配时 > line） */
	endLine?: number;
	/** 行内字节偏移的首个命中位置（兼容旧数据缺失） */
	col?: number;
	preview: string;
	ranges: Array<{ start: number; end: number }>;
	isContext?: boolean;
}

/**
 * 多行匹配跨越的额外行数（0 = 单行）。
 * 结束行缺失时按 0 处理（单行匹配的历史数据不应凭空多出 +N）。
 */
export function extraLineCountOf(match: SearchMatchLike): number {
	const end = typeof match.endLine === 'number' ? match.endLine : match.line;
	const extra = end - match.line;
	return Number.isFinite(extra) && extra > 0 ? extra : 0;
}

/** 行号列是否需要展示（showLineNumbers 开启，或多行匹配需承载 +N 标记） */
export function shouldShowLineNo(match: SearchMatchLike, showLineNumbers: boolean): boolean {
	return showLineNumbers || extraLineCountOf(match) > 0;
}

/**
 * 行号列文本：形如 `12:`（显示行号）或 `12:+3`（多行匹配）。
 * 关闭行号时只输出 `+N`，保证多行匹配的跨行信息不丢。
 */
export function lineNoTextOf(match: SearchMatchLike, showLineNumbers: boolean): string {
	const extra = extraLineCountOf(match);
	const head = showLineNumbers ? `${match.line}:` : '';
	return `${head}${extra > 0 ? `+${extra}` : ''}`;
}

/** 把 rg 的行内字节偏移换算为 1-based 列（与 Monaco 列口径一致） */
function byteOffsetToColumn(lineText: string, byteOffset: number): number {
	if (!Number.isFinite(byteOffset) || byteOffset <= 0) {
		return 1;
	}
	try {
		const bytes = new TextEncoder().encode(lineText);
		if (byteOffset >= bytes.length) {
			return lineText.length + 1;
		}
		return new TextDecoder().decode(bytes.subarray(0, byteOffset)).length + 1;
	} catch {
		return Math.floor(byteOffset) + 1;
	}
}

/** 命中行复制文本：`行,列: 内容`；多行匹配的后续行用 `行: 内容` */
export function formatMatchForClipboard(match: SearchMatchLike): string {
	const first = match.ranges[0];
	const startCol = first ? byteOffsetToColumn(match.preview, first.start) : 1;
	const lines = match.preview.split('\n');
	const head = `${match.line},${startCol}: ${lines[0] ?? ''}`;
	if (lines.length === 1) {
		return head;
	}
	return [head, ...lines.slice(1).map((text, i) => `${match.line + i + 1}: ${text}`)].join('\n');
}

/** 全部结果复制文本：按文件分块（路径 + 缩进的 `行,列: 内容` 列表），空块自动跳过 */
export function formatAllResultsForClipboard(
	files: Array<{ rel: string; matches: Array<SearchMatchLike & { isContext?: boolean }> }>,
): string {
	const blocks: string[] = [];
	for (const file of files) {
		const rows = file.matches
			.filter((m) => !m.isContext)
			.map((m) => {
				const first = m.ranges[0];
				const col = first ? byteOffsetToColumn(m.preview, first.start) : 1;
				return `  ${m.line},${col}: ${m.preview}`;
			});
		if (rows.length > 0) {
			blocks.push([file.rel, ...rows].join('\n'));
		}
	}
	return blocks.join('\n\n');
}

/**
 * 整行替换后预览（用于行 hover 标题）：把所有命中的区间替换为替换文本。
 * 替换文本为空或区间非法时原样返回。
 */
export function previewWithReplace(match: SearchMatchLike, replaceText: string): string {
	if (!replaceText) {
		return match.preview;
	}
	const valid = match.ranges.filter((r) => r.start >= 0 && r.end > r.start && r.start < match.preview.length);
	if (valid.length === 0) {
		return match.preview;
	}
	let out = '';
	let cursor = 0;
	for (const r of valid) {
		if (r.start < cursor) {
			continue;
		}
		out += match.preview.slice(cursor, r.start) + replaceText;
		cursor = Math.min(r.end, match.preview.length);
	}
	return out + match.preview.slice(cursor);
}
