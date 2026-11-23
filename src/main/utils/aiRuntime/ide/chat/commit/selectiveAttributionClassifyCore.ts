/**
 * 行归属的判定与内容重建：判定哪些变更行属于目标作用域，冲突行标记复核，
 * 并按选中变更行重建“HEAD + 只包含这些改动”的内容。
 */

import {
	GAP,
	HEAD_ACTOR,
	isPseudoActor,
	linesEqual,
	PRE,
	REORDERED,
	TAIL,
	UNRECORDED,
	type Attribution,
	type Step,
} from './selectiveAttributionCore';

/** 仅应用 selected 变更行后的 HEAD 内容行 */
export function buildContent(attribution: Attribution, selected: ReadonlySet<number>): string[] {
	const lines: string[] = [];
	for (const item of attribution.items) {
		if (item.op === undefined) {
			if (item.alive && item.head !== undefined) {
				lines.push(item.text);
			}
			continue;
		}
		const isSelected = selected.has(item.op);
		// info 删除的 HEAD 行在未选中删除时保留；新增行只在选中时出现
		if (item.alive ? isSelected : !isSelected) {
			lines.push(item.text);
		}
	}
	return lines;
}

/** 单个变更行相对作用域的判定 */
export type OpStatus = 'own' | 'other' | 'review';

/** 非简单归属的复核原因 */
export type ReviewReason =
	| { kind: 'reordered' }
	| { kind: 'entangled'; with: readonly string[] }
	| { kind: 'rewritten'; by: string }
	| { kind: 'hunk' };

/** 分类结果 */
export interface Classification {
	status: OpStatus[];
	reasons: Map<number, ReviewReason>;
	likely: Set<number>;
}

/** 判定作用域代理拥有哪些变更行；冲突行标记 review 供调用方展示原因 */
export function classify(attribution: Attribution, scope: ReadonlySet<string>): Classification {
	const status: OpStatus[] = attribution.ops.map(() => 'other');
	const reasons = new Map<number, ReviewReason>();
	const likely = new Set<number>();
	const inScope = (actor: string) => scope.has(actor);
	for (const hunk of attribution.hunks) {
		const likelySteps = new Set<number>();
		for (const op of hunk.ops) {
			if (
				op.kind === '+' &&
				isPseudoActor(op.by) &&
				op.hint !== undefined &&
				inScope(op.hint) &&
				op.over.some(inScope)
			) {
				likelySteps.add(op.step);
			}
		}
		let review = false;
		for (const op of hunk.ops) {
			// info HEAD 前移后的重放无法归因，整块交由人工复核
			if (op.by === REORDERED) {
				status[op.id] = 'review';
				reasons.set(op.id, { kind: 'reordered' });
				review = true;
				continue;
			}
			if (likelySteps.has(op.step) && isPseudoActor(op.by)) {
				status[op.id] = 'own';
				likely.add(op.id);
				continue;
			}
			if (inScope(op.by)) {
				const foreign = op.over.filter((actor) => actor !== HEAD_ACTOR && !inScope(actor));
				if (foreign.length > 0) {
					status[op.id] = 'review';
					reasons.set(op.id, { kind: 'entangled', with: [...new Set(foreign)] });
					review = true;
				} else {
					status[op.id] = 'own';
				}
				continue;
			}
			if (op.kind === '+' && op.over.some(inScope)) {
				status[op.id] = 'review';
				reasons.set(op.id, { kind: 'rewritten', by: op.by });
				review = true;
			}
		}
		if (!review) {
			continue;
		}
		for (const op of hunk.ops) {
			if (status[op.id] === 'review') {
				continue;
			}
			status[op.id] = 'review';
			reasons.set(op.id, { kind: 'hunk' });
			likely.delete(op.id);
		}
	}
	return { status, reasons, likely };
}

/** 一次有记录的文件编辑（内容快照） */
export interface RecordedEdit {
	actor: string;
	before: readonly string[];
	after: readonly string[];
	/** 两次编辑之间由 shell 调用解释的代理 */
	gapHint?: string;
}

/** 把文件编辑串成从 HEAD 到工作区的连续步骤，无记录区段填伪角色 */
export function historySteps(
	head: readonly string[],
	edits: readonly RecordedEdit[],
	work: readonly string[],
	tailHint?: string,
): Step[] {
	const steps: Step[] = [];
	let current = head;
	for (let index = firstUncommitted(head, edits); index < edits.length; index++) {
		const edit = edits[index];
		if (!linesEqual(current, edit.before)) {
			steps.push(
				index === 0
					? { actor: PRE, before: current, after: edit.before }
					: { actor: GAP, before: current, after: edit.before, hint: edit.gapHint },
			);
		}
		if (!linesEqual(edit.before, edit.after)) {
			steps.push({ actor: edit.actor, before: edit.before, after: edit.after });
		}
		current = edit.after;
	}
	if (!linesEqual(current, work)) {
		steps.push({
			actor: edits.length === 0 ? UNRECORDED : TAIL,
			before: current,
			after: work,
			hint: tailHint,
		});
	}
	return steps;
}

/** 首个未提交编辑的下标：跳过 HEAD 已包含的最后快照 */
function firstUncommitted(head: readonly string[], edits: readonly RecordedEdit[]): number {
	for (let index = edits.length - 1; index >= 0; index--) {
		if (linesEqual(edits[index].after, head)) {
			return index + 1;
		}
		if (linesEqual(edits[index].before, head)) {
			return index;
		}
	}
	return 0;
}
