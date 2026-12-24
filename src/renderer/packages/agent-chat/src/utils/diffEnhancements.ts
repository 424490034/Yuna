/**
 * diff 展示增强纯函数：行内逐词差异与未变更上下文折叠。
 */
import { classifyUnifiedDiffLines, type UnifiedDiffLineKind } from './unifiedDiffLines';

/** 行内差异片段种类 */
export type DiffWordSegmentKind = 'equal' | 'add' | 'del';

/** 行内差异片段 */
export interface DiffWordSegment {
	kind: DiffWordSegmentKind;
	text: string;
}

/** 折叠后的 diff 行：普通行或未变更上下文折叠占位 */
export type DiffFoldedRow =
	| { type: 'line'; index: number; text: string; kind: UnifiedDiffLineKind }
	| { type: 'fold'; startIndex: number; endIndex: number; count: number };

/** LCS 两侧 token 数乘积上限，超过时退化为整段删除后整段新增 */
const MAX_LCS_CELLS = 40000;

/**
 * 从行分类统计新增与删除数量。
 * @param kinds 与 diff 行等长的分类数组
 * @returns 新增与删除行数
 */
export function countDiffStatsFromKinds(kinds: readonly UnifiedDiffLineKind[]): {
	additions: number;
	deletions: number;
} {
	let additions = 0;
	let deletions = 0;
	for (const kind of kinds) {
		if (kind === 'add') additions += 1;
		else if (kind === 'del') deletions += 1;
	}
	return { additions, deletions };
}

/** 行 token 拆分：连续空白 / 连续字母数字下划线 / 单个其余字符 */
const TOKEN_PATTERN = /\s+|[A-Za-z0-9_]+|[\s\S]/gu;

/**
 * 将一行拆成保留全部字符的 token 序列。
 * @param line 待拆分文本
 * @returns token 数组
 */
function tokenizeLine(line: string): string[] {
	return line.match(TOKEN_PATTERN) ?? [];
}

/**
 * 追加片段，相邻同类片段合并以减少后续 DOM 节点。
 * @param segments 输出片段数组
 * @param kind 片段种类
 * @param text 片段文本
 */
function pushSegment(segments: DiffWordSegment[], kind: DiffWordSegmentKind, text: string): void {
	if (text.length === 0) {
		return;
	}
	const last = segments[segments.length - 1];
	if (last?.kind === kind) {
		last.text += text;
		return;
	}
	segments.push({ kind, text });
}

/**
 * 对中间差异段做 LCS，输出 equal/del/add 片段。
 * @param oldTokens 旧行中间 token
 * @param newTokens 新行中间 token
 * @param out 输出片段数组
 */
function appendLcsSegments(
	oldTokens: readonly string[],
	newTokens: readonly string[],
	out: DiffWordSegment[]
): void {
	const oldLength = oldTokens.length;
	const newLength = newTokens.length;
	if (oldLength === 0) {
		for (const token of newTokens) {
			pushSegment(out, 'add', token);
		}
		return;
	}
	if (newLength === 0) {
		for (const token of oldTokens) {
			pushSegment(out, 'del', token);
		}
		return;
	}
	// 超大中间段跳过 LCS，避免平方级开销
	if (oldLength * newLength > MAX_LCS_CELLS) {
		for (const token of oldTokens) {
			pushSegment(out, 'del', token);
		}
		for (const token of newTokens) {
			pushSegment(out, 'add', token);
		}
		return;
	}
	// 动态规划表：dp[i][j] 表示旧行 i 起与新行 j 起的 LCS 长度
	const dp: number[][] = Array.from({ length: oldLength + 1 }, () =>
		new Array<number>(newLength + 1).fill(0)
	);
	for (let i = oldLength - 1; i >= 0; i -= 1) {
		for (let j = newLength - 1; j >= 0; j -= 1) {
			dp[i][j] =
				oldTokens[i] === newTokens[j]
					? dp[i + 1][j + 1] + 1
					: Math.max(dp[i + 1][j], dp[i][j + 1]);
		}
	}
	// 按 LCS 回溯生成片段
	let i = 0;
	let j = 0;
	while (i < oldLength && j < newLength) {
		const oldToken = oldTokens[i];
		const newToken = newTokens[j];
		if (oldToken === newToken) {
			pushSegment(out, 'equal', oldToken);
			i += 1;
			j += 1;
		} else if (dp[i + 1][j] >= dp[i][j + 1]) {
			pushSegment(out, 'del', oldToken);
			i += 1;
		} else {
			pushSegment(out, 'add', newToken);
			j += 1;
		}
	}
	while (i < oldLength) {
		pushSegment(out, 'del', oldTokens[i]);
		i += 1;
	}
	while (j < newLength) {
		pushSegment(out, 'add', newTokens[j]);
		j += 1;
	}
}

/**
 * 计算两行的 token 级差异：先剥离公共前后缀，再对中间段做 LCS。
 * 返回的扁平片段按旧行/新行分别过滤 add/del 后即可还原两侧原文。
 * @param oldLine 旧行内容（不含 diff 前导标记）
 * @param newLine 新行内容（不含 diff 前导标记）
 * @returns equal/add/del 片段数组
 */
export function computeIntraLineDiff(oldLine: string, newLine: string): DiffWordSegment[] {
	const oldTokens = tokenizeLine(oldLine);
	const newTokens = tokenizeLine(newLine);
	const segments: DiffWordSegment[] = [];
	// 公共前缀 token 数
	let prefix = 0;
	while (
		prefix < oldTokens.length &&
		prefix < newTokens.length &&
		oldTokens[prefix] === newTokens[prefix]
	) {
		prefix += 1;
	}
	// 公共后缀 token 数（不与前缀重叠）
	let suffix = 0;
	while (
		suffix < oldTokens.length - prefix &&
		suffix < newTokens.length - prefix &&
		oldTokens[oldTokens.length - 1 - suffix] === newTokens[newTokens.length - 1 - suffix]
	) {
		suffix += 1;
	}
	for (let i = 0; i < prefix; i += 1) {
		pushSegment(segments, 'equal', oldTokens[i]);
	}
	const oldMiddle = oldTokens.slice(prefix, oldTokens.length - suffix);
	const newMiddle = newTokens.slice(prefix, newTokens.length - suffix);
	appendLcsSegments(oldMiddle, newMiddle, segments);
	for (let i = oldTokens.length - suffix; i < oldTokens.length; i += 1) {
		pushSegment(segments, 'equal', oldTokens[i]);
	}
	return segments;
}

/** 逐词高亮最多处理的成对增删行数，超出后其余行退化为整行着色 */
const MAX_WORD_HIGHLIGHT_PAIRS = 600;

/**
 * 去掉 add/del 行的 diff 前导标记，得到纯内容。
 * @param line 带 `+`/`-` 前缀的 diff 行
 * @returns 去掉首字符后的内容
 */
function stripDiffMarker(line: string): string {
	return line.length > 0 ? line.slice(1) : '';
}

/**
 * 按行内差异片段还原某一侧文本，只保留 equal 与指定侧片段。
 * @param segments computeIntraLineDiff 的扁平片段
 * @param side 需要还原的侧（新增或删除）
 * @returns 该侧的片段数组
 */
function projectSegments(
	segments: readonly DiffWordSegment[],
	side: 'add' | 'del'
): DiffWordSegment[] {
	const projected: DiffWordSegment[] = [];
	for (const segment of segments) {
		if (segment.kind === 'equal' || segment.kind === side) {
			pushSegment(projected, segment.kind, segment.text);
		}
	}
	return projected;
}

/**
 * 为连续的增删行块按位置配对，计算每一对的行内逐词片段。
 * 返回行索引到该侧片段的映射；未配对或内容相同的行不产生条目。
 * @param lines diff 按行拆分后的数组
 * @param kinds 与 lines 等长的行分类
 * @returns 行索引到逐词片段的映射
 */
export function computeDiffWordHighlights(
	lines: readonly string[],
	kinds: readonly UnifiedDiffLineKind[]
): Map<number, DiffWordSegment[]> {
	const highlights = new Map<number, DiffWordSegment[]>();
	// 剩余可配对预算：超大 diff 只高亮前面的块，避免平方级累计开销
	let remainingPairs = MAX_WORD_HIGHLIGHT_PAIRS;
	let index = 0;
	while (index < lines.length && remainingPairs > 0) {
		const kind = kinds[index];
		if (kind !== 'add' && kind !== 'del') {
			index += 1;
			continue;
		}
		// 收集连续的增删行块，遇到上下文/元信息行即结束
		let blockEnd = index;
		while (blockEnd < lines.length) {
			const blockKind = kinds[blockEnd];
			if (blockKind !== 'add' && blockKind !== 'del') {
				break;
			}
			blockEnd += 1;
		}
		const deleteIndices: number[] = [];
		const addIndices: number[] = [];
		for (let cursor = index; cursor < blockEnd; cursor += 1) {
			if (kinds[cursor] === 'del') {
				deleteIndices.push(cursor);
			} else {
				addIndices.push(cursor);
			}
		}
		const pairCount = Math.min(deleteIndices.length, addIndices.length);
		for (let pair = 0; pair < pairCount && remainingPairs > 0; pair += 1) {
			const deleteIndex = deleteIndices[pair];
			const addIndex = addIndices[pair];
			if (deleteIndex === undefined || addIndex === undefined) {
				continue;
			}
			const oldContent = stripDiffMarker(lines[deleteIndex] ?? '');
			const newContent = stripDiffMarker(lines[addIndex] ?? '');
			if (oldContent === newContent) {
				continue;
			}
			const segments = computeIntraLineDiff(oldContent, newContent);
			highlights.set(deleteIndex, projectSegments(segments, 'del'));
			highlights.set(addIndex, projectSegments(segments, 'add'));
			remainingPairs -= 1;
		}
		index = blockEnd;
	}
	return highlights;
}

/**
 * 折叠长段未变更上下文：每段保留首尾各 maxUnchanged 行，中间折叠为一行提示。
 * @param lines diff 按行拆分后的数组
 * @param maxUnchanged 首尾保留的上下文行数
 * @param kinds 可选的预分类结果，避免重复分类大 diff
 * @returns 折叠后的行数组，fold 行通过 index 区间引用原始行
 */
export function foldDiffContext(
	lines: readonly string[],
	maxUnchanged = 3,
	kinds?: readonly UnifiedDiffLineKind[]
): DiffFoldedRow[] {
	const lineKinds = kinds ?? classifyUnifiedDiffLines(lines);
	const keep = Math.max(0, Math.floor(maxUnchanged));
	const rows: DiffFoldedRow[] = [];
	let index = 0;
	while (index < lines.length) {
		if (lineKinds[index] !== 'context') {
			rows.push({
				type: 'line',
				index,
				text: lines[index] ?? '',
				kind: lineKinds[index] ?? 'context',
			});
			index += 1;
			continue;
		}
		// 定位连续上下文行区间
		let runEnd = index;
		while (runEnd < lines.length && lineKinds[runEnd] === 'context') {
			runEnd += 1;
		}
		const runLength = runEnd - index;
		if (runLength <= keep * 2) {
			for (let i = index; i < runEnd; i += 1) {
				rows.push({ type: 'line', index: i, text: lines[i] ?? '', kind: 'context' });
			}
		} else {
			for (let i = index; i < index + keep; i += 1) {
				rows.push({ type: 'line', index: i, text: lines[i] ?? '', kind: 'context' });
			}
			rows.push({
				type: 'fold',
				startIndex: index + keep,
				endIndex: runEnd - keep,
				count: runLength - keep * 2,
			});
			for (let i = runEnd - keep; i < runEnd; i += 1) {
				rows.push({ type: 'line', index: i, text: lines[i] ?? '', kind: 'context' });
			}
		}
		index = runEnd;
	}
	return rows;
}
