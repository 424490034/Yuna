/**
 * 行级归属核心：把文件从 HEAD 到工作区的变更行归属到代理。
 *
 * 调用方把文件历史描述为连续 Step（已记录编辑带代理 id，无记录区段带伪角色），
 * attribute 以保留删除行的总序重放历史，得到每个变更行的作者；分类与内容重建见
 * selectiveAttributionClassifyCore。
 */

import { computeLineRuns } from '../../../native/nativeDiffBridge';
import { cancelReinsertions, type Item } from './selectiveAttributionItemsCore';

/** 文件首条记录前已存在的行 */
export const PRE = '~pre';
/** 两次记录之间由无记录方（脚本/格式化）改动的行 */
export const GAP = '~gap';
/** 最后一次记录之后由无记录方改动的行 */
export const TAIL = '~tail';
/** 完全无记录覆盖的行 */
export const UNRECORDED = '~none';
/** HEAD 独立前移后重放无法与净差异吻合的行 */
export const REORDERED = '~reordered';
/** HEAD 原有行的作者 */
export const HEAD_ACTOR = '~head';

/** 是否为伪角色（无记录方） */
export function isPseudoActor(actor: string): boolean {
	return actor.startsWith('~');
}

/** 内容拆行：null（文件不存在）无行，空串有一行空行 */
export function toLines(text: string | null): string[] {
	return text === null ? [] : text.split('\n');
}

/** toLines 的逆运算 */
export function fromLines(lines: readonly string[]): string | null {
	return lines.length === 0 ? null : lines.join('\n');
}

/** 一次内容转换；before 必须等于上一步的 after */
export interface Step {
	/** 代理 id 或伪角色 */
	actor: string;
	before: readonly string[];
	after: readonly string[];
	/** 伪角色步骤：覆盖该改动的 shell 调用代理 */
	hint?: string;
}

/** HEAD 到工作区的一行变更 */
export interface ChangeOp {
	/** 在 Attribution.ops 中的下标 */
	id: number;
	kind: '+' | '-';
	text: string;
	/** 插入（+）或删除（-）该行的角色 */
	by: string;
	/** + 行在所属步骤内替换掉的角色 */
	over: readonly string[];
	/** 产生该变更的步骤下标 */
	step: number;
	hint?: string;
}

/** 相邻变更行组成的连续区块 */
export interface Hunk {
	ops: ChangeOp[];
	headStart: number;
	headCount: number;
	workStart: number;
	workCount: number;
}

/** 归属结果 */
export interface Attribution {
	readonly ops: readonly ChangeOp[];
	readonly hunks: readonly Hunk[];
	readonly items: readonly Item[];
}

/** 两个行列表间的变更区域：a[i1,i2) 变为 b[j1,j2) */
export interface Region {
	i1: number;
	i2: number;
	j1: number;
	j2: number;
}

/** 行列表是否完全相同 */
export function linesEqual(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((line, index) => line === b[index]);
}

/** 两个行列表的变更区域（相同区段省略） */
export function changedRegions(a: readonly string[], b: readonly string[]): Region[] {
	if (a.length === 0 || b.length === 0) {
		return a.length === 0 && b.length === 0 ? [] : [{ i1: 0, i2: a.length, j1: 0, j2: b.length }];
	}
	const regions: Region[] = [];
	let i = 0;
	let j = 0;
	let open: Region | undefined;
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
 * 重放步骤，得到 HEAD 到工作区的变更行及其作者。
 * headMoved：首次记录后 HEAD 又改过该文件，重放可能与净差异错位，需按净差异复核。
 * @throws 链条不连续或未以工作区内容结束时抛出
 */
export function attribute(
	head: readonly string[],
	steps: readonly Step[],
	work: readonly string[],
	headMoved = false,
): Attribution {
	let items: Item[] = head.map((text, index) => ({
		text,
		alive: true,
		head: index,
		by: HEAD_ACTOR,
		over: [],
		step: -1,
	}));
	steps.forEach((step, stepIndex) => {
		const aliveAt: number[] = [];
		items.forEach((item, index) => {
			if (item.alive) {
				aliveAt.push(index);
			}
		});
		if (aliveAt.length !== step.before.length || aliveAt.some((index, n) => items[index].text !== step.before[n])) {
			throw new Error(`attribution chain broken at step ${stepIndex} (${step.actor})`);
		}
		const insertions: Array<{ at: number; items: Item[] }> = [];
		for (const region of changedRegions(step.before, step.after)) {
			const over = new Set<string>();
			for (let n = region.i1; n < region.i2; n++) {
				const item = items[aliveAt[n]];
				item.alive = false;
				item.deletedBy = step.actor;
				item.deletedStep = stepIndex;
				item.deletedHint = step.hint;
				over.add(item.by);
			}
			if (region.j2 === region.j1) {
				continue;
			}
			const added = step.after.slice(region.j1, region.j2).map((text): Item => ({
				text,
				alive: true,
				by: step.actor,
				over: [...over],
				step: stepIndex,
				hint: step.hint,
			}));
			const at =
				region.i2 > region.i1
					? aliveAt[region.i2 - 1] + 1
					: region.i1 < aliveAt.length
						? aliveAt[region.i1]
						: items.length;
			insertions.push({ at, items: added });
		}
		// info 后面的区域位置更高：从后往前插入，前面区域的下标保持有效
		for (let n = insertions.length - 1; n >= 0; n--) {
			items.splice(insertions[n].at, 0, ...insertions[n].items);
		}
		items = cancelReinsertions(items, HEAD_ACTOR);
	});
	const alive = items.filter((item) => item.alive).map((item) => item.text);
	if (!linesEqual(alive, work)) {
		throw new Error('attribution chain does not end at the worktree content');
	}
	const replay = deriveOps(items);
	// info 只有首次记录前已有未提交改动时，HEAD 前移才可能让重放与净差异错位
	if (!headMoved || steps[0]?.actor !== PRE || replay.ops.length === Math.abs(work.length - head.length)) {
		return replay;
	}
	return reconcileNetHunks(head, work, replay, changedRegions(head, work));
}

/**
 * 按 HEAD 到工作区的净差异复核重放结果：只有恰好覆盖一个净变更区块的 hunk 保留，
 * 其余整块标记为 reordered 交由人工复核，避免只提交一半改动。
 */
function reconcileNetHunks(
	head: readonly string[],
	work: readonly string[],
	replay: Attribution,
	regions: readonly Region[],
): Attribution {
	const byRange = new Map(replay.hunks.map((hunk) => [`${hunk.headStart}:${hunk.workStart}`, hunk]));
	const kept = regions.map((region) => {
		const hunk = byRange.get(`${region.i1}:${region.j1}`);
		return hunk && hunk.headCount === region.i2 - region.i1 && hunk.workCount === region.j2 - region.j1
			? hunk
			: undefined;
	});
	if (regions.length === replay.hunks.length && kept.every((hunk) => hunk !== undefined)) {
		return replay;
	}
	const disputedRemoved = new Set<string>();
	const disputedAdded = new Set<string>();
	const dispute = (region: Region) => {
		for (let index = region.i1; index < region.i2; index++) {
			disputedRemoved.add(head[index]);
		}
		for (let index = region.j1; index < region.j2; index++) {
			disputedAdded.add(work[index]);
		}
	};
	regions.forEach((region, index) => {
		if (!kept[index]) {
			dispute(region);
		}
	});
	// info 保留区块若含争议区块增删的同一行，也可能只提交一半改动，需一并复核
	for (let grew = true; grew; ) {
		grew = false;
		regions.forEach((region, index) => {
			const hunk = kept[index];
			if (hunk?.ops.some((op) => (op.kind === '+' ? disputedRemoved : disputedAdded).has(op.text))) {
				kept[index] = undefined;
				dispute(region);
				grew = true;
			}
		});
	}
	const sources = replay.items.filter((item) => item.op !== undefined);
	const result: Item[] = [];
	const base = { by: HEAD_ACTOR, over: [], step: -1 } as const;
	let index = 0;
	regions.forEach((region, n) => {
		for (; index < region.i1; index++) {
			result.push({ ...base, text: head[index], head: index, alive: true });
		}
		const hunk = kept[n];
		if (hunk) {
			for (const op of hunk.ops) {
				result.push(sources[op.id]);
			}
			index = region.i2;
			return;
		}
		for (; index < region.i2; index++) {
			result.push({ ...base, text: head[index], head: index, alive: false, deletedBy: REORDERED });
		}
		for (let j = region.j1; j < region.j2; j++) {
			result.push({ ...base, text: work[j], by: REORDERED, alive: true });
		}
	});
	for (; index < head.length; index++) {
		result.push({ ...base, text: head[index], head: index, alive: true });
	}
	return deriveOps(result);
}

/** 由重放后的行项派生变更行与区块 */
function deriveOps(items: Item[]): Attribution {
	const ops: ChangeOp[] = [];
	const hunks: Hunk[] = [];
	let headLine = 0;
	let workLine = 0;
	let hunk: Hunk | undefined;
	for (const item of items) {
		const anchor = item.alive && item.head !== undefined;
		const deletedHead = !item.alive && item.head !== undefined;
		const inserted = item.alive && item.head === undefined;
		if (anchor) {
			hunk = undefined;
			headLine++;
			workLine++;
			continue;
		}
		if (!deletedHead && !inserted) {
			continue;
		}
		if (!hunk) {
			hunk = { ops: [], headStart: headLine, headCount: 0, workStart: workLine, workCount: 0 };
			hunks.push(hunk);
		}
		const op: ChangeOp = deletedHead
			? {
					id: ops.length,
					kind: '-',
					text: item.text,
					by: item.deletedBy ?? UNRECORDED,
					over: [],
					step: item.deletedStep ?? -1,
					hint: item.deletedHint,
				}
			: {
					id: ops.length,
					kind: '+',
					text: item.text,
					by: item.by,
					over: item.over,
					step: item.step,
					hint: item.hint,
				};
		item.op = op.id;
		ops.push(op);
		hunk.ops.push(op);
		if (deletedHead) {
			headLine++;
			hunk.headCount++;
		} else {
			workLine++;
			hunk.workCount++;
		}
	}
	return { ops, hunks, items };
}

export {
	buildContent,
	classify,
	historySteps,
	type Classification,
	type OpStatus,
	type RecordedEdit,
	type ReviewReason,
} from './selectiveAttributionClassifyCore';
