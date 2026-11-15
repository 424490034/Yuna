/**
 * SCM 行级暂存的 diff 解析纯函数：把 unified diff 文本拆为 hunk 结构，推导行级暂存所需的
 * original（HEAD）/modified（工作区）行号与 LineChange 集合，供 git:stageRange 消费。
 */

/** 单个 hunk 的解析结果 */
export interface ParsedDiffHunk {
	/** hunk 头 @@ 行原文 */
	header: string;
	/** original（HEAD/旧版）侧起始行号（1-based） */
	oldStart: number;
	/** original 侧行数 */
	oldLines: number;
	/** modified（工作区/新版）侧起始行号（1-based） */
	newStart: number;
	/** modified 侧行数 */
	newLines: number;
	/** hunk 内逐行（含前缀 + / - / 空格；不含 @@ 头） */
	lines: ParsedDiffLine[];
}

/** hunk 内单行 */
export interface ParsedDiffLine {
	/** 行前缀：'+' 新增 / '-' 删除 / ' ' 上下文 */
	kind: '+' | '-' | ' ';
	/** 行内容（不含前缀） */
	text: string;
	/** original 侧行号（上下文与删除行有值，新增行为 null） */
	oldLineNo: number | null;
	/** modified 侧行号（上下文与新增行有值，删除行为 null） */
	newLineNo: null | number;
}

/** 单文件 diff 的解析结果 */
export interface ParsedDiff {
	/** 依次排列的 hunk */
	hunks: ParsedDiffHunk[];
}

/**
 * 解析单文件 unified diff 文本为 hunk 结构。
 * @param diff unified diff 全文（git:diffPreviews 单文件片段）
 * @returns 解析结果；无法解析的行被忽略（容错）
 */
export function parseDiffHunks(diff: string): ParsedDiff {
	const hunks: ParsedDiffHunk[] = [];
	/** 当前正在填充的 hunk */
	let current: ParsedDiffHunk | null = null;
	// original/new 侧游标：下一个内容行的行号
	let oldCursor = 0;
	let newCursor = 0;
	// 剩余 old/new 内容行配额（由 @@ 头声明）
	let oldQuota = 0;
	let newQuota = 0;
	for (const rawLine of diff.split('\n')) {
		if (rawLine.startsWith('@@ ')) {
			// 解析 @@ -old[,n] +new[,n] @@ 头
			const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(rawLine);
			if (!m) {
				continue;
			}
			current = {
				header: rawLine,
				oldStart: Number(m[1]),
				oldLines: m[2] === undefined ? 1 : Number(m[2]),
				newStart: Number(m[3]),
				newLines: m[4] === undefined ? 1 : Number(m[4]),
				lines: [],
			};
			hunks.push(current);
			oldCursor = current.oldStart;
			newCursor = current.newStart;
			oldQuota = current.oldLines;
			newQuota = current.newLines;
			continue;
		}
		if (!current) {
			// hunk 头之前的 meta 行（diff --git / index 等）不进入 hunk
			continue;
		}
		if (rawLine.startsWith('\\')) {
			// \ No newline at end of file 标记不占行号
			continue;
		}
		const prefix = rawLine.charAt(0);
		const text = rawLine.slice(1);
		if (prefix === '+') {
			// 配额耗尽时的 + 行视为正文误判（宽松处理：仍按新增计入）
			current.lines.push({ kind: '+', text, oldLineNo: null, newLineNo: newCursor });
			newCursor += 1;
			if (newQuota > 0) newQuota -= 1;
		} else if (prefix === '-') {
			current.lines.push({ kind: '-', text, oldLineNo: oldCursor, newLineNo: null });
			oldCursor += 1;
			if (oldQuota > 0) oldQuota -= 1;
		} else if (prefix === ' ' || rawLine === '') {
			// 空行视为上下文行（unified diff 上下文空行前缀为单空格，行尾空格常被 strip）
			current.lines.push({ kind: ' ', text, oldLineNo: oldCursor, newLineNo: newCursor });
			oldCursor += 1;
			newCursor += 1;
			if (oldQuota > 0) oldQuota -= 1;
			if (newQuota > 0) newQuota -= 1;
		}
		// 其他行（文件头误入 hunk 等）忽略
	}
	return { hunks };
}

/**
 * 从 hunk 集合推导 Monaco LineChange 形状集合（git:stageRange 的 changes 参数）。
 * 同一变更区内的连续 `-`/`+` 行聚合为一块（修改块）；纯插入块 originalLength=0、
 * 纯删除块 modifiedLength=0；上下文行结束当前聚合块。
 * @param hunks 解析后的 hunk 集合
 * @returns changes 数组（跨 hunk 顺序拼接）
 */
export function buildLineChanges(
	hunks: readonly ParsedDiffHunk[],
): Array<{ originalStart: number; originalLength: number; modifiedStart: number; modifiedLength: number }> {
	const changes: Array<{ originalStart: number; originalLength: number; modifiedStart: number; modifiedLength: number }> = [];
	for (const hunk of hunks) {
		/** 当前聚合中的变更块（old/new 起点为 null 表示该侧尚未出现行） */
		let open: { originalStart: number | null; originalLength: number; modifiedStart: number | null; modifiedLength: number } | null = null;
		// 最近一次出现的 original 侧行号（纯插入块的锚点来源）
		let prevOld: number | null = null;
		/** 结束并落盘当前聚合块 */
		const flush = () => {
			if (!open) {
				return;
			}
			changes.push({
				originalStart: open.originalStart ?? open.modifiedStart ?? 0,
				originalLength: open.originalLength,
				modifiedStart: open.modifiedStart ?? open.originalStart ?? 0,
				modifiedLength: open.modifiedLength,
			});
			open = null;
		};
		for (const line of hunk.lines) {
			if (line.kind === ' ') {
				// 上下文行结束当前聚合块
				flush();
				prevOld = line.oldLineNo ?? prevOld;
				continue;
			}
			if (line.kind === '+') {
				if (!open) {
					// 纯插入块锚点：最近 original 行号 +1（hunk 起始插入则取 hunk.oldStart）
					open = {
						originalStart: prevOld === null ? hunk.oldStart : prevOld + 1,
						originalLength: 0,
						modifiedStart: line.newLineNo,
						modifiedLength: 0,
					};
				}
				open.modifiedLength += 1;
				if (open.modifiedStart === null) {
					open.modifiedStart = line.newLineNo;
				}
			} else {
				if (!open) {
					open = { originalStart: line.oldLineNo, originalLength: 0, modifiedStart: null, modifiedLength: 0 };
				}
				open.originalLength += 1;
			}
			prevOld = line.oldLineNo ?? prevOld;
		}
		flush();
	}
	return changes;
}

/**
 * 计算 hunk 的选区范围（git:stageRange 的 selection 参数，modified 侧 1-based 闭区间）。
 * @param hunk 目标 hunk
 * @returns 选区；空 hunk 返回 null
 */
export function hunkSelection(hunk: ParsedDiffHunk): { start: number; end: number } | null {
	// 取 hunk 内 modified 侧首个与末个有效行号
	let start: number | null = null;
	let end: number | null = null;
	for (const line of hunk.lines) {
		const no = line.newLineNo;
		if (no !== null) {
			if (start === null) start = no;
			end = no;
		}
	}
	if (start === null || end === null) {
		return null;
	}
	return { start, end };
}

/**
 * 计算 hunk 内被选中的行集合的选区范围（「暂存所选行」，modified 侧闭区间）。
 * @param lines 用户点选的行（需含 newLineNo）
 * @returns 选区；无有效行返回 null
 */
export function selectedLinesSelection(lines: readonly ParsedDiffLine[]): { start: number; end: number } | null {
	let start: number | null = null;
	let end: number | null = null;
	for (const line of lines) {
		const no = line.newLineNo;
		if (no !== null) {
			if (start === null || no < start) start = no;
			if (end === null || no > end) end = no;
		}
	}
	if (start === null || end === null) {
		return null;
	}
	return { start, end };
}

/**
 * 从 diff 文本重建 modified（工作区）侧完整内容：hunk 新增/上下文行 + 原稿被替换区间外的行。
 * 用于 git:stageRange 的 modifiedContent 入参。
 * @param originalContent HEAD 原稿全文
 * @param parsed 解析后的 hunk 集合
 * @returns 工作区侧全文
 */
export function rebuildModifiedContent(originalContent: string, parsed: ParsedDiff): string {
	const originalLines = originalContent.split('\n');
	const out: string[] = [];
	// original 侧游标：下一个待复制的行号
	let cursor = 1;
	for (const hunk of parsed.hunks) {
		// 复制 hunk 起点之前的 original 行
		while (cursor < hunk.oldStart && cursor <= originalLines.length) {
			out.push(originalLines[cursor - 1] ?? '');
			cursor += 1;
		}
		// 跳过 original 侧被 hunk 覆盖的行
		cursor = hunk.oldStart + hunk.oldLines;
		// 输出 hunk 的 modified 侧内容（含上下文/新增，剔除删除行）
		for (const line of hunk.lines) {
			if (line.kind !== '-') {
				out.push(line.text);
			}
		}
	}
	// 追加尾部剩余行
	while (cursor <= originalLines.length) {
		out.push(originalLines[cursor - 1] ?? '');
		cursor += 1;
	}
	return out.join('\n');
}
