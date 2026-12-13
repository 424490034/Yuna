/**
 * hashline 编辑告警核心：在 native 引擎成功写入后补充模型可见提示。
 *
 * native 引擎的 `PUT N.=M:` 语义是整段替换；若 body 行数少于范围行数，
 * 被省略的保留行会静默消失。本模块按「成功+警告」口径追加提示，不阻断写入。
 * 同时对 Markdown 的范围跨结构边界给出启发式告警。
 */

/** hashline 范围操作（仅 `PUT N.=M:`） */
export interface HashlinePutRange {
	/** 起始行号（1-based） */
	start: number;
	/** 结束行号（1-based，闭区间） */
	end: number;
	/** body 行（已剥离前导 `+`） */
	bodyLines: string[];
}

/** `PUT N.=M:` 操作头 */
const PUT_RANGE_RE = /^\s*PUT\s+(\d+)\.=(\d+):\s*$/;

/** Markdown 标题行 */
const MD_HEADING_RE = /^#{1,6}\s/;

/** Markdown 列表项起始行 */
const MD_LIST_ITEM_RE = /^\s*(?:[-*+]|\d+\.)\s/;

/** Markdown 引用行 */
const MD_QUOTE_RE = /^\s*>/;

/**
 * 解析 hashline 输入中的 `PUT N.=M:` 范围操作。
 * @param input hashline 补丁文本
 * @returns 范围操作列表
 */
export function parseHashlinePutRanges(input: string): HashlinePutRange[] {
	const lines = input.split(/\r?\n/);
	const out: HashlinePutRange[] = [];
	for (let index = 0; index < lines.length; index += 1) {
		const match = PUT_RANGE_RE.exec(lines[index] ?? '');
		if (!match) {
			continue;
		}
		const start = Number(match[1]);
		const end = Number(match[2]);
		const bodyLines: string[] = [];
		let cursor = index + 1;
		while (cursor < lines.length && (lines[cursor] ?? '').startsWith('+')) {
			bodyLines.push((lines[cursor] ?? '').slice(1));
			cursor += 1;
		}
		out.push({ start, end, bodyLines });
		index = cursor - 1;
	}
	return out;
}

/** 文件是否为 Markdown（按扩展名） */
function isMarkdownPath(filePath: string): boolean {
	return /\.(?:md|mdx|markdown)$/i.test(filePath.trim());
}

/**
 * 统计每行是否处于 fenced code block 内（含围栏行本身）。
 * @param lines 原文行
 * @returns 与 lines 等长的布尔数组
 */
function fenceLineMask(lines: readonly string[]): boolean[] {
	const mask: boolean[] = new Array(lines.length).fill(false);
	let fence: string | null = null;
	for (let index = 0; index < lines.length; index += 1) {
		const line = lines[index] ?? '';
		const trimmed = line.trimStart();
		if (fence === null) {
			const open = /^(```+|~~~+)/.exec(trimmed);
			if (open) {
				fence = open[1] ?? '```';
				mask[index] = true;
			}
			continue;
		}
		mask[index] = true;
		if (trimmed.startsWith(fence)) {
			fence = null;
		}
	}
	return mask;
}

/** 行是否为列表/引用块的续行（上一非空行同型且当前行不是新块起点） */
function isBlockContinuation(lines: readonly string[], index: number): boolean {
	const line = lines[index] ?? '';
	if (MD_LIST_ITEM_RE.test(line) || MD_QUOTE_RE.test(line)) {
		return false;
	}
	for (let prev = index - 1; prev >= 0; prev -= 1) {
		const prevLine = lines[prev] ?? '';
		if (prevLine.trim() === '') {
			return false;
		}
		if (MD_LIST_ITEM_RE.test(prevLine) || MD_QUOTE_RE.test(prevLine)) {
			return true;
		}
		return false;
	}
	return false;
}

/**
 * 生成 Markdown 范围跨结构边界的启发式告警。
 * @param preText 编辑前全文
 * @param ranges 范围操作
 * @returns 告警文本列表
 */
function buildMarkdownBoundaryWarnings(
	preText: string,
	ranges: readonly HashlinePutRange[],
): string[] {
	const lines = preText.split(/\r?\n/);
	const fenceMask = fenceLineMask(lines);
	const warnings: string[] = [];
	for (const range of ranges) {
		const startIndex = range.start - 1;
		const endIndex = range.end - 1;
		if (startIndex < 0 || endIndex >= lines.length || startIndex > endIndex) {
			continue;
		}
		// info 围栏内但未覆盖完整围栏：提示可能切断代码块
		const startInFence = fenceMask[startIndex] === true;
		const endInFence = fenceMask[endIndex] === true;
		if (startInFence || endInFence) {
			const startsAtFence = /^\s*(```+|~~~+)/.test(lines[startIndex] ?? '');
			const endsAtFence = /^\s*(```+|~~~+)/.test(lines[endIndex] ?? '');
			if ((startInFence && !startsAtFence) || (endInFence && !endsAtFence)) {
				warnings.push(
					`Warning: PUT ${range.start}.=${range.end} starts or ends inside a fenced code block; the code block may be split.`,
				);
			}
		}
		// info 范围内含标题行（非起始行）：提示跨越 Markdown 章节边界
		for (let index = startIndex + 1; index <= endIndex; index += 1) {
			if (MD_HEADING_RE.test(lines[index] ?? '')) {
				warnings.push(
					`Warning: PUT ${range.start}.=${range.end} crosses a Markdown heading boundary at line ${index + 1}; consider splitting the edit.`,
				);
				break;
			}
		}
		// info 起止落在列表/引用块中间：提示可能腰斩块
		if (isBlockContinuation(lines, startIndex)) {
			warnings.push(
				`Warning: PUT ${range.start}.=${range.end} starts in the middle of a list/blockquote block; include the block opener or use a gap PUT.`,
			);
		}
		if (endIndex + 1 < lines.length) {
			const next = lines[endIndex + 1] ?? '';
			const current = lines[endIndex] ?? '';
			const sameList = MD_LIST_ITEM_RE.test(current) && MD_LIST_ITEM_RE.test(next);
			const sameQuote = MD_QUOTE_RE.test(current) && MD_QUOTE_RE.test(next);
			if (sameList || sameQuote) {
				warnings.push(
					`Warning: PUT ${range.start}.=${range.end} ends before the list/blockquote block is complete; the block may be split.`,
				);
			}
		}
	}
	return warnings;
}

/**
 * 构建 hashline 编辑成功后的告警（省略保留行 + Markdown 结构边界）。
 * @param args 输入补丁、目标路径、编辑前全文
 * @returns 告警文本列表
 */
export function buildHashlineEditWarnings(args: {
	input: string;
	filePath: string;
	preText?: string;
}): string[] {
	if (!args.input.trim()) {
		return [];
	}
	const ranges = parseHashlinePutRanges(args.input);
	const warnings: string[] = [];
	for (const range of ranges) {
		const span = range.end - range.start + 1;
		if (span > 0 && range.bodyLines.length < span) {
			warnings.push(
				`Warning: PUT ${range.start}.=${range.end} replaced ${span} line(s) with ${range.bodyLines.length} line(s). ` +
					`If you intended insertion, use PUT >${range.start}: or PUT <${range.start}:; to delete, use CUT ${range.start}.=${range.end}.`,
			);
		}
	}
	if (args.preText && isMarkdownPath(args.filePath)) {
		warnings.push(...buildMarkdownBoundaryWarnings(args.preText, ranges));
	}
	return warnings;
}

/** 失败文本中的结构化错误分类标记（`[errorKind=...]` / `[errorKind: ...]`） */
const FAILURE_KIND_RE = /\[errorKind\s*[=:]\s*([a-z_]+)\]/i;

/**
 * 按失败分类或正文关键词生成一行自包含的可重试提示。
 * @param kind 错误分类（缺失时按正文关键词兜底）
 * @param text 失败回执正文
 * @returns 提示文本；无法判断时返回 undefined
 */
function failureHintForKind(kind: string | undefined, text: string): string | undefined {
	const kindLower = (kind ?? '').toLowerCase();
	if (kindLower === 'stale_tag' || /file (?:changed|was modified)|tag is stale|no longer match/i.test(text)) {
		return 'Hint: the file changed since its tag was read; re-read it to get a fresh [path#TAG] and line numbers, then retry the edit.';
	}
	if (kindLower === 'no_match' || /never (?:shown|displayed)|not been displayed|not visible/i.test(text)) {
		return 'Hint: re-read the target lines (or read the edited region) so every anchored line has been displayed, then retry the edit.';
	}
	if (kindLower === 'out_of_range' || /outside .*line|range end .* outside|anchor line .* outside/i.test(text)) {
		return 'Hint: re-read the file to get its current line count, adjust the range, then retry the edit.';
	}
	if (kindLower === 'missing_tag' || /section header/i.test(text)) {
		return 'Hint: prefix the payload with the [path#TAG] section header returned by read, then retry the edit.';
	}
	if (kindLower === 'out_of_order') {
		return 'Hint: order the ranges in ascending, non-overlapping order, then retry the edit.';
	}
	if (kindLower === 'non_prefixed_body') {
		return 'Hint: every body line must start with "+", then retry the edit.';
	}
	if (kindLower === 'empty_range') {
		return 'Hint: use CUT to delete a range or add body lines to replace it, then retry the edit.';
	}
	return undefined;
}

/**
 * 构建 hashline 编辑失败后的可重试上下文提示（一行自包含，不重复已有指引）。
 * @param text 失败回执文本
 * @returns 需要追加的提示行（可能为空）
 */
export function buildHashlineEditFailureHints(text: string): string[] {
	const trimmed = text.trim();
	if (!trimmed) {
		return [];
	}
	const kind = FAILURE_KIND_RE.exec(trimmed)?.[1];
	const hint = failureHintForKind(kind, trimmed);
	if (!hint) {
		return [];
	}
	// info 已有等价恢复指引时不重复追加
	if (/Hint:[^\n]*(?:re-read|read the target|prefix the payload|order the ranges|every body line|use CUT|retry)/i.test(trimmed)) {
		return [];
	}
	return [hint];
}
