/**
 * 提交预览核心：把 unified patch 渲染为便于阅读的预览。
 *
 * 工具输出会按列宽截断每一行，长行就地修改时难以分辨。此类行折叠为一条 `!` 行：
 * 用 `[-删除-]` / `{+新增+}` 标出改动，保留邻接原文，`…` 表示省略的其余内容。
 * 其余行按 patch 原样输出；没有可折叠行时返回原 patch。
 */

import { changedRegions } from './selectiveAttributionCore';

/** 超过该长度的变更行才尝试折叠 */
const WIDE_LINE = 240;
/** 折叠行在每处改动两侧保留的未变字符数 */
const WORD_CONTEXT = 40;
/** 一次预览用于比对的词级比较上限，避免重写文件时卡顿 */
const MAX_WORD_WORK = 2 ** 24;
/** 折叠标记：删除左/右、新增左/右 */
const WORD_MARKS = ['[-', '-]', '{+', '+}'];
/** patch 中的无换行标记 */
const NO_EOL_MARKER = '\\ No newline at end of file';
/** hunk 头，分组为旧/新行数 */
const HUNK = /^@@ -\d+,(\d+) \+\d+,(\d+) @@$/;

/** 按词、空白与标点切分一行，并记录每段起始位置与行尾位置 */
function splitWords(line: string): { words: string[]; starts: number[] } {
	const words: string[] = [];
	const starts: number[] = [];
	const pattern = /(\s+|[^\p{L}\p{N}_]+|[\p{L}\p{N}_]+)/gu;
	for (const match of line.matchAll(pattern)) {
		words.push(match[0]);
		starts.push(match.index ?? 0);
	}
	starts.push(line.length);
	return { words, starts };
}

/** 改动标记后占用的字符数 */
function markedLength(removed: string, added: string): number {
	return (removed ? removed.length + 4 : 0) + (added ? added.length + 4 : 0);
}

/** 截取首尾未变文本，中间用 `…` 表示 */
function cutKept(text: string, left: number, right: number): string {
	let head = left;
	let tail = text.length - right;
	if (tail - head < 2) {
		return text;
	}
	// info 不把代理对切成半个字符
	if ((text.charCodeAt(head - 1) & 0xfc00) === 0xd800) {
		head--;
	}
	if ((text.charCodeAt(tail) & 0xfc00) === 0xdc00) {
		tail++;
	}
	return `${text.slice(0, head)}…${text.slice(tail)}`;
}

/**
 * 把 before 就地改为 after 的 `!` 行。
 * 无法在列宽内排布、改动标记反超原行、或原文与标记冲突时返回 null，保留原始两行。
 */
function wordRow(before: string, after: string, columns: number, budget: { work: number }): string | null {
	const old = splitWords(before);
	const now = splitWords(after);
	const shorter = Math.min(old.words.length, now.words.length);
	let head = 0;
	while (head < shorter && old.words[head] === now.words[head]) {
		head++;
	}
	let tail = 0;
	while (tail < shorter - head && old.words[old.words.length - 1 - tail] === now.words[now.words.length - 1 - tail]) {
		tail++;
	}
	const oldMiddle = old.words.slice(head, old.words.length - tail);
	const newMiddle = now.words.slice(head, now.words.length - tail);
	const worst = oldMiddle.length * newMiddle.length;
	if (worst > budget.work) {
		return null;
	}
	const regions = changedRegions(oldMiddle, newMiddle);
	let changed = 0;
	for (const region of regions) {
		changed += region.i2 - region.i1 + region.j2 - region.j1;
	}
	budget.work -= Math.min(worst, (oldMiddle.length + newMiddle.length) * changed);

	const kept: string[] = [];
	const changes: Array<[removed: string, added: string]> = [];
	let cursor = 0;
	for (const region of regions) {
		const oldStart = old.starts[head + region.i1];
		const gap = before.slice(cursor, oldStart);
		const removed = before.slice(oldStart, old.starts[head + region.i2]);
		const added = after.slice(now.starts[head + region.j1], now.starts[head + region.j2]);
		cursor = oldStart + removed.length;
		const last = changes.at(-1);
		// info 相邻改动合并为一段，可读性更好且不增加长度时合并
		if (
			last &&
			markedLength(last[0] + gap + removed, last[1] + gap + added) <=
				markedLength(last[0], last[1]) + gap.length + markedLength(removed, added)
		) {
			last[0] += gap + removed;
			last[1] += gap + added;
		} else {
			kept.push(gap);
			changes.push([removed, added]);
		}
	}
	kept.push(before.slice(cursor));

	const longer = Math.max(before.length, after.length);
	let marked = 1;
	for (const [removed, added] of changes) {
		marked += markedLength(removed, added);
	}
	if (changes.length === 0 || marked > longer) {
		return null;
	}
	const removals = changes.filter(([removed]) => removed).length;
	const additions = changes.filter(([, added]) => added).length;
	const marks = [removals, removals, additions, additions];
	for (let context = WORD_CONTEXT; ; context >>= 1) {
		let row = '!';
		changes.forEach(([removed, added], index) => {
			row += cutKept(kept[index], index > 0 ? context : 0, context);
			if (removed) {
				row += `[-${removed}-]`;
			}
			if (added) {
				row += `{+${added}+}`;
			}
		});
		row += cutKept(kept[changes.length], context, 0);
		const unbounded = columns <= 0 || Buffer.byteLength(row, 'utf8') <= columns;
		// info 原文本身含标记字符会让折叠行产生歧义
		const unambiguous = WORD_MARKS.every((mark, index) => row.split(mark).length - 1 === marks[index]);
		if (row.length <= longer && unbounded && unambiguous) {
			return row;
		}
		if (context === 0) {
			return null;
		}
	}
}

/**
 * 把 unified patch 渲染为预览。
 * columns 为工具输出的列宽上限（0 表示不限制）；没有折叠时原样返回 patch。
 */
export function formatPatchPreview(patch: string, columns: number): string {
	const lines = patch.split('\n');
	const view: string[] = [];
	const budget = { work: MAX_WORD_WORK };
	let folded = false;
	let index = 0;
	while (index < lines.length) {
		const hunk = HUNK.exec(lines[index]);
		view.push(lines[index++]);
		if (!hunk) {
			continue;
		}
		let oldLeft = Number(hunk[1]);
		let newLeft = Number(hunk[2]);
		while (oldLeft > 0 || newLeft > 0) {
			const start = index;
			if (lines[index]?.startsWith(' ')) {
				index++;
				oldLeft--;
				newLeft--;
				if (lines[index] === NO_EOL_MARKER) {
					index++;
				}
				for (let n = start; n < index; n++) {
					view.push(lines[n]);
				}
				continue;
			}
			// info 一个改动块：先删除行，再新增行
			while (oldLeft > 0 && lines[index]?.startsWith('-')) {
				index++;
				oldLeft--;
			}
			const removedEnd = index;
			const oldNoEol = lines[index] === NO_EOL_MARKER;
			if (oldNoEol) {
				index++;
			}
			const addedStart = index;
			while (newLeft > 0 && lines[index]?.startsWith('+')) {
				index++;
				newLeft--;
			}
			const addedEnd = index;
			const newNoEol = lines[index] === NO_EOL_MARKER;
			if (newNoEol) {
				index++;
			}
			// info 不是预期 hunk 结构时原样输出
			if (index === start) {
				return patch;
			}
			const count = removedEnd - start === addedEnd - addedStart ? removedEnd - start : 0;
			let shown = 0;
			for (let n = 0; n < count; n++) {
				if (lines[start + n].length <= WIDE_LINE + 1 && lines[addedStart + n].length <= WIDE_LINE + 1) {
					continue;
				}
				const unterminated = n === count - 1 && oldNoEol;
				if (unterminated !== (n === count - 1 && newNoEol)) {
					continue;
				}
				const row = wordRow(lines[start + n].slice(1), lines[addedStart + n].slice(1), columns, budget);
				if (row === null) {
					continue;
				}
				for (let m = shown; m < n; m++) {
					view.push(lines[start + m]);
				}
				for (let m = shown; m < n; m++) {
					view.push(lines[addedStart + m]);
				}
				view.push(row);
				if (unterminated) {
					view.push(NO_EOL_MARKER);
				}
				shown = n + 1;
				folded = true;
			}
			if (shown === 0) {
				for (let n = start; n < index; n++) {
					view.push(lines[n]);
				}
			} else if (shown < count) {
				for (let m = shown; m < count; m++) {
					view.push(lines[start + m]);
				}
				if (oldNoEol) {
					view.push(NO_EOL_MARKER);
				}
				for (let m = shown; m < count; m++) {
					view.push(lines[addedStart + m]);
				}
				if (newNoEol) {
					view.push(NO_EOL_MARKER);
				}
			}
		}
	}
	return folded ? view.join('\n') : patch;
}
