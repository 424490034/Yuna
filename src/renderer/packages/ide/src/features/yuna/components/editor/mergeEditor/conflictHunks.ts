/**
 * conflictHunks — 合并编辑器三方冲突区块计算。
 *
 * 以共同祖先为基准分别对比当前与传入两侧，得到行级变更区间，
 * 再将基础范围重叠的区间合并为冲突区块，供文件级接受操作使用。
 */

/** 三方冲突区块（行下标均为 0 基、右开区间） */
export interface ConflictHunk {
	/** 共同祖先起始行 */
	baseStart: number;
	/** 共同祖先结束行 */
	baseEnd: number;
	/** 当前侧起始行 */
	oursStart: number;
	/** 当前侧结束行 */
	oursEnd: number;
	/** 传入侧起始行 */
	theirsStart: number;
	/** 传入侧结束行 */
	theirsEnd: number;
	/** 当前侧是否修改该基础区间 */
	oursChanged: boolean;
	/** 传入侧是否修改该基础区间 */
	theirsChanged: boolean;
	/** 两侧是否都修改了该基础区间 */
	conflicting: boolean;
}

/** 单侧变更区间：基础行范围与对应侧行范围 */
interface LineHunk {
	/** 基础起始行 */
	baseStart: number;
	/** 基础结束行 */
	baseEnd: number;
	/** 对应侧起始行 */
	sideStart: number;
	/** 对应侧结束行 */
	sideEnd: number;
}

/** LCS 矩阵规模上限，超出时整段视为一次变更以控制内存 */
const LCS_LIMIT = 4_000_000;

/** 文本按行切分（统一换行并保留末尾空行，便于原样还原结尾换行） */
export function splitLines(text: string): string[] {
	return text.replace(/\r\n?/g, '\n').split('\n');
}
/** 回溯 LCS 矩阵得到匹配行下标对 */
function lcsPairs(a: readonly string[], b: readonly string[]): Array<[number, number]> {
	const n = a.length;
	const m = b.length;
	const dp: Int32Array[] = [];
	for (let i = 0; i <= n; i += 1) {
		dp.push(new Int32Array(m + 1));
	}
	for (let i = 1; i <= n; i += 1) {
		for (let j = 1; j <= m; j += 1) {
			dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
		}
	}
	const pairs: Array<[number, number]> = [];
	let i = n;
	let j = m;
	while (i > 0 && j > 0) {
		if (a[i - 1] === b[j - 1]) {
			pairs.push([i - 1, j - 1]);
			i -= 1;
			j -= 1;
		} else if (dp[i - 1][j] >= dp[i][j - 1]) {
			i -= 1;
		} else {
			j -= 1;
		}
	}
	pairs.reverse();
	return pairs;
}

/** 对已裁剪的中段执行 LCS 差分，输出变更区间 */
function diffMiddle(a: readonly string[], b: readonly string[]): LineHunk[] {
	const pairs = lcsPairs(a, b);
	const hunks: LineHunk[] = [];
	let baseIndex = 0;
	let sideIndex = 0;
	for (const [baseMatch, sideMatch] of pairs) {
		if (baseMatch > baseIndex || sideMatch > sideIndex) {
			hunks.push({
				baseStart: baseIndex,
				baseEnd: baseMatch,
				sideStart: sideIndex,
				sideEnd: sideMatch,
			});
		}
		baseIndex = baseMatch + 1;
		sideIndex = sideMatch + 1;
	}
	if (baseIndex < a.length || sideIndex < b.length) {
		hunks.push({
			baseStart: baseIndex,
			baseEnd: a.length,
			sideStart: sideIndex,
			sideEnd: b.length,
		});
	}
	return hunks;
}

/** 计算 base → side 的变更区间（先裁剪相同前后缀以减少差分规模） */
function diffHunks(base: readonly string[], side: readonly string[]): LineHunk[] {
	let prefix = 0;
	while (prefix < base.length && prefix < side.length && base[prefix] === side[prefix]) {
		prefix += 1;
	}
	let suffix = 0;
	while (
		suffix < base.length - prefix &&
		suffix < side.length - prefix &&
		base[base.length - 1 - suffix] === side[side.length - 1 - suffix]
	) {
		suffix += 1;
	}
	const baseMid = base.slice(prefix, base.length - suffix);
	const sideMid = side.slice(prefix, side.length - suffix);
	if (baseMid.length === 0 && sideMid.length === 0) {
		return [];
	}
	if (baseMid.length * sideMid.length > LCS_LIMIT) {
		return [{ baseStart: 0, baseEnd: baseMid.length, sideStart: 0, sideEnd: sideMid.length }];
	}
	return diffMiddle(baseMid, sideMid).map((hunk) => ({
		baseStart: hunk.baseStart + prefix,
		baseEnd: hunk.baseEnd + prefix,
		sideStart: hunk.sideStart + prefix,
		sideEnd: hunk.sideEnd + prefix,
	}));
}

/** 区间重叠或插入点落在对方范围内即视为同一组 */
function overlaps(a: LineHunk, b: LineHunk): boolean {
	const aInsert = a.baseStart === a.baseEnd;
	const bInsert = b.baseStart === b.baseEnd;
	if (aInsert && bInsert) {
		return a.baseStart === b.baseStart;
	}
	if (aInsert) {
		return a.baseStart >= b.baseStart && a.baseStart <= b.baseEnd;
	}
	if (bInsert) {
		return b.baseStart >= a.baseStart && b.baseStart <= a.baseEnd;
	}
	return a.baseStart < b.baseEnd && b.baseStart < a.baseEnd;
}
/** 将基础下标映射到对应侧下标（跨过变更区间时累加偏移） */
function mapBaseIndex(index: number, hunks: readonly LineHunk[]): number {
	let delta = 0;
	for (const hunk of hunks) {
		if (index >= hunk.baseEnd) {
			delta += hunk.sideEnd - hunk.sideStart - (hunk.baseEnd - hunk.baseStart);
			continue;
		}
		if (index <= hunk.baseStart) {
			break;
		}
		return hunk.sideStart;
	}
	return index + delta;
}

/** 将一组两侧变更区间折叠为冲突区块 */
function buildHunk(
	group: ReadonlyArray<LineHunk & { side: 'ours' | 'theirs' }>,
	oursHunks: readonly LineHunk[],
	theirsHunks: readonly LineHunk[],
): ConflictHunk {
	const ours = group.filter((hunk) => hunk.side === 'ours');
	const theirs = group.filter((hunk) => hunk.side === 'theirs');
	const baseStart = Math.min(...group.map((hunk) => hunk.baseStart));
	const baseEnd = Math.max(...group.map((hunk) => hunk.baseEnd));
	const oursStart = ours.length ? Math.min(...ours.map((hunk) => hunk.sideStart)) : mapBaseIndex(baseStart, oursHunks);
	const oursEnd = ours.length ? Math.max(...ours.map((hunk) => hunk.sideEnd)) : mapBaseIndex(baseEnd, oursHunks);
	const theirsStart = theirs.length ? Math.min(...theirs.map((hunk) => hunk.sideStart)) : mapBaseIndex(baseStart, theirsHunks);
	const theirsEnd = theirs.length ? Math.max(...theirs.map((hunk) => hunk.sideEnd)) : mapBaseIndex(baseEnd, theirsHunks);
	return {
		baseStart,
		baseEnd,
		oursStart,
		oursEnd,
		theirsStart,
		theirsEnd,
		oursChanged: ours.length > 0,
		theirsChanged: theirs.length > 0,
		conflicting: ours.length > 0 && theirs.length > 0,
	};
}

/** 合并两侧变更区间：基础范围相交的区间归入同一冲突区块 */
function combineHunks(oursHunks: readonly LineHunk[], theirsHunks: readonly LineHunk[]): ConflictHunk[] {
	const all: Array<LineHunk & { side: 'ours' | 'theirs' }> = [
		...oursHunks.map((hunk) => ({ ...hunk, side: 'ours' as const })),
		...theirsHunks.map((hunk) => ({ ...hunk, side: 'theirs' as const })),
	];
	all.sort((a, b) => a.baseStart - b.baseStart || a.baseEnd - b.baseEnd);
	const groups: Array<Array<LineHunk & { side: 'ours' | 'theirs' }>> = [];
	for (const hunk of all) {
		const current = groups[groups.length - 1];
		if (current && current.some((item) => overlaps(item, hunk))) {
			current.push(hunk);
		} else {
			groups.push([hunk]);
		}
	}
	return groups.map((group) => buildHunk(group, oursHunks, theirsHunks));
}

/** 计算基础/当前/传入三方冲突区块 */
export function computeConflictHunks(baseText: string, oursText: string, theirsText: string): ConflictHunk[] {
	const base = splitLines(baseText);
	const ours = splitLines(oursText);
	const theirs = splitLines(theirsText);
	return combineHunks(diffHunks(base, ours), diffHunks(base, theirs));
}

/** 统计真正的双侧冲突区块数 */
export function countConflicts(hunks: readonly ConflictHunk[]): number {
	return hunks.reduce((total, hunk) => (hunk.conflicting ? total + 1 : total), 0);
}

/** 生成「接受双方」结果：冲突区块当前在前传入在后，单侧传入改动直接应用 */
export function mergeBoth(baseText: string, oursText: string, theirsText: string): string {
	const hunks = computeConflictHunks(baseText, oursText, theirsText);
	const ours = splitLines(oursText);
	const theirs = splitLines(theirsText);
	const result = [...ours];
	for (let index = hunks.length - 1; index >= 0; index -= 1) {
		const hunk = hunks[index];
		const theirsSlice = theirs.slice(hunk.theirsStart, hunk.theirsEnd);
		const segment = hunk.conflicting
			? [...ours.slice(hunk.oursStart, hunk.oursEnd), ...theirsSlice]
			: hunk.theirsChanged && !hunk.oursChanged
				? theirsSlice
				: null;
		if (segment) {
			result.splice(hunk.oursStart, hunk.oursEnd - hunk.oursStart, ...segment);
		}
	}
	return result.join('\n');
}
