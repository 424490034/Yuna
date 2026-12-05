/**
 * 编辑日志的行增量核心：把两次文件内容表示为按行替换的增量，并可重放回内容。
 *
 * 增量为有序的 `[起始行, 删除行数, 插入行]`；起始行按较早内容的行号计算。
 * 重建失败（越界或顺序错乱）时返回 undefined，调用方据此判定记录不可重放。
 */

import crypto from 'node:crypto';
import { computeLineRuns } from '../../../native/nativeDiffBridge';

/** 单条记录内可精确比对的增删行上限；超过则整块替换 */
const MAX_DELTA_EDITS = 1024;

/** 一行变更：起始行、删除行数、插入行 */
export type LineDelta = Array<[start: number, removed: number, inserted: string[]]>;

/** 内容拆行：null（文件不存在）无行，空串有一行空行 */
export function toLines(text: string | null): string[] {
	return text === null ? [] : text.split('\n');
}

/** toLines 的逆运算 */
export function fromLines(lines: readonly string[]): string | null {
	return lines.length === 0 ? null : lines.join('\n');
}

/** 增量中的一段变更区域 */
interface DeltaRegion {
	i1: number;
	i2: number;
	j1: number;
	j2: number;
}

/** 两个行列表的变更区域；变更行数超过上限时返回 undefined */
function regionsWithin(a: readonly string[], b: readonly string[], maxEdits: number): DeltaRegion[] | undefined {
	if (a.length === 0 || b.length === 0) {
		return [{ i1: 0, i2: a.length, j1: 0, j2: b.length }];
	}
	const regions: DeltaRegion[] = [];
	let changed = 0;
	let i = 0;
	let j = 0;
	let open: DeltaRegion | undefined;
	for (const run of computeLineRuns(a, b)) {
		const count = run.count;
		if (!run.added && !run.removed) {
			if (open) {
				regions.push(open);
			}
			open = undefined;
			i += count;
			j += count;
			continue;
		}
		changed += count;
		if (changed > maxEdits) {
			return undefined;
		}
		open ??= { i1: i, i2: i, j1: j, j2: j };
		if (run.removed) {
			i += count;
			open.i2 = i;
		} else {
			j += count;
			open.j2 = j;
		}
	}
	if (open) {
		regions.push(open);
	}
	return regions;
}

/**
 * 两次内容之间的行增量。
 * 公共前后缀先剥离；中间重写超过上限时整理为一整块替换。
 */
export function lineDelta(from: readonly string[], to: readonly string[]): LineDelta {
	const shorter = Math.min(from.length, to.length);
	let head = 0;
	while (head < shorter && from[head] === to[head]) {
		head++;
	}
	let tail = 0;
	while (tail < shorter - head && from[from.length - 1 - tail] === to[to.length - 1 - tail]) {
		tail++;
	}
	const a = from.slice(head, from.length - tail);
	const b = to.slice(head, to.length - tail);
	const regions = regionsWithin(a, b, MAX_DELTA_EDITS) ?? [{ i1: 0, i2: a.length, j1: 0, j2: b.length }];
	return regions.map((region): LineDelta[number] => [
		head + region.i1,
		region.i2 - region.i1,
		b.slice(region.j1, region.j2),
	]);
}

/** 把增量应用到行列表；不匹配时返回 undefined */
export function applyDelta(lines: readonly string[], delta: LineDelta): readonly string[] | undefined {
	if (delta.length === 0) {
		return lines;
	}
	const parts: Array<readonly string[]> = [];
	let at = 0;
	for (const [start, removed, inserted] of delta) {
		if (start < at || start + removed > lines.length) {
			return undefined;
		}
		parts.push(lines.slice(at, start), inserted);
		at = start + removed;
	}
	parts.push(lines.slice(at));
	return parts.flat();
}

/** 内容摘要；不存在的文件用 `-` */
export function contentSum(text: string | null): string {
	return text === null ? '-' : crypto.createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16);
}
