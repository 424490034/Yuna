/**
 * 草稿报告核心：生成符号化摘要、复核说明与单文件详情。
 */

import type { ChangeOp } from './selectiveAttributionCore';
import type { Draft, FileChange, SelectionTarget } from './selectiveDraft';
import { matchFiles } from './selectiveDraftSelectionCore';
import { shortCommitRef } from '../../../../git/commitCodePointCore';

/** 报告需要的草稿视图 */
export type DraftReportView = Pick<Draft, 'head' | 'branch' | 'scope' | 'agents' | 'staged' | 'skipped' | 'files'>;

/** 行数统计 */
interface Counts {
	added: number;
	removed: number;
}

/** 统计变更行数（新建/删除文件的末行换行不计入行数） */
function countOps(file: FileChange, ops: Iterable<ChangeOp> = file.attribution?.ops ?? []): Counts {
	const last = file.attribution?.ops.at(-1);
	const newline = (file.head === null || file.work === null) && last?.text === '' ? last : undefined;
	const counts = { added: 0, removed: 0 };
	for (const op of ops) {
		if (op === newline) {
			continue;
		}
		if (op.kind === '+') {
			counts.added++;
		} else {
			counts.removed++;
		}
	}
	return counts;
}

/** 模式变更描述 */
function modeChange(file: FileChange): string {
	return file.headMode && file.mode && file.headMode !== file.mode ? ` mode ${file.headMode} → ${file.mode}` : '';
}

/** 整体提交原因标签 */
function wholeLabel(file: FileChange): string {
	switch (file.whole) {
		case 'symlink':
			return 'symlink';
		case 'mode':
			return `file,${modeChange(file)}`;
		default:
			return 'binary, non-UTF-8, or large file';
	}
}

/** 计数展示 */
function formatCounts(counts: Counts): string {
	const parts: string[] = [];
	if (counts.added > 0) {
		parts.push(`+${counts.added}`);
	}
	if (counts.removed > 0) {
		parts.push(`−${counts.removed}`);
	}
	return parts.join(' ') || '±0';
}

/** 复核原因描述 */
function describeReview(file: FileChange, opId: number): string {
	const reason = file.classification?.reasons.get(opId);
	if (!reason) {
		return 'needs review';
	}
	if (reason.kind === 'reordered') {
		return 'replayed edits disagree with the HEAD-to-worktree diff after a reorder; review the net change';
	}
	if (reason.kind === 'entangled') {
		return `edits lines added by ${reason.with.join(', ')} that were never committed`;
	}
	if (reason.kind === 'rewritten') {
		return `in-scope lines rewritten afterwards by ${reason.by}`;
	}
	return 'shares a hunk with a change that needs review';
}

/** 是否需要关注 */
function needsAttention(file: FileChange): boolean {
	if (!file.attribution) {
		return file.hint !== undefined && !file.wholeSelected;
	}
	const status = file.classification?.status ?? [];
	const selected = file.selected.size;
	if (selected > 0 && selected < file.attribution.ops.length) {
		return true;
	}
	return file.attribution.ops.some((op) => status[op.id] === 'review' && !file.selected.has(op.id));
}

/** 单文件摘要 */
function describeFile(
	file: FileChange,
	scope: ReadonlySet<string>,
): { selected?: string; review: string[]; outOfScopeAgents: Set<string> } {
	const outOfScopeAgents = new Set(file.editors.filter((agent) => !scope.has(agent)));
	if (!file.attribution) {
		const label = wholeLabel(file);
		if (file.wholeSelected) {
			return { selected: `  ✓ ${file.path}  whole ${label}`, review: [], outOfScopeAgents };
		}
		const reason = file.hint
			? `modified during ${file.hint.agent}'s ${file.hint.tool}`
			: file.editors.some((agent) => scope.has(agent))
				? `edited by ${file.editors.join(', ')}`
				: undefined;
		return { review: reason ? [`  ? ${file.path}  whole ${label}; ${reason}`] : [], outOfScopeAgents };
	}
	const { ops, hunks } = file.attribution;
	const status = file.classification?.status ?? [];
	const chosen = ops.filter((op) => file.selected.has(op.id));
	const review: string[] = [];
	hunks.forEach((hunk, index) => {
		const reviewOps = hunk.ops.filter((op) => status[op.id] === 'review' && !file.selected.has(op.id));
		if (reviewOps.length === 0) {
			return;
		}
		const reasons = new Set(reviewOps.map((op) => `review: ${describeReview(file, op.id)}`));
		review.push(`  ? ${file.path}  hunk ${index + 1}: ${[...reasons].join('; ')}`);
	});
	for (const op of ops) {
		if (status[op.id] === 'other' && !op.by.startsWith('~') && !scope.has(op.by)) {
			outOfScopeAgents.add(op.by);
		}
	}
	if (chosen.length === 0) {
		return { review, outOfScopeAgents };
	}
	const leftOut = ops.filter((op) => !file.selected.has(op.id));
	const mark = leftOut.length === 0 ? '✓' : '◐';
	let line = `  ${mark} ${file.path}  ${formatCounts(countOps(file, chosen))}${modeChange(file)}`;
	if (leftOut.length > 0) {
		line += ` of ${formatCounts(countOps(file))}; left out: ${[
			...new Set(leftOut.map((op) => (op.by.startsWith('~') ? 'unrecorded' : op.by))),
		].join(', ')}`;
	}
	return { selected: line, review, outOfScopeAgents };
}

/** 单文件详情 */
function renderFile(file: FileChange): string {
	if (!file.attribution) {
		const mark = file.wholeSelected ? '✓' : file.hint ? '?' : '·';
		const hint = file.hint ? `; modified during ${file.hint.agent}'s ${file.hint.tool}` : '';
		return `${file.path}  whole-file change (${wholeLabel(file)})${hint}\n  1 ${mark} whole file`;
	}
	const status = file.classification?.status ?? [];
	const chosen = file.attribution.ops.filter((op) => file.selected.has(op.id));
	const lines = [
		`${file.path}  ${formatCounts(countOps(file, chosen))} of ${formatCounts(countOps(file))} selected${modeChange(file)}`,
	];
	for (const op of file.attribution.ops) {
		const mark = file.selected.has(op.id) ? '✓' : status[op.id] === 'review' ? '?' : '·';
		const owner = op.by.startsWith('~') ? 'unrecorded' : op.by;
		lines.push(`  ${op.kind}${op.text}    ← ${owner}  ${mark}`);
	}
	return lines.join('\n');
}

/** 摘要：选中项、需复核项与保留项 */
export function renderDraftSummary(view: DraftReportView): string {
	const running = view.agents.filter((agent) => agent.inScope && agent.running).map((agent) => agent.id);
	const lines = [
		`HEAD ${shortCommitRef(view.head)}${view.branch ? ` on ${view.branch}` : ''} · scope: ${[
			...view.scope,
		].join(', ')}` + (running.length > 0 ? ` (still running: ${running.join(', ')})` : ''),
	];
	const selected: string[] = [];
	const review: string[] = [];
	const otherAgents = new Map<string, number>();
	let notYours = 0;
	for (const file of view.files) {
		const described = describeFile(file, view.scope);
		if (described.selected) {
			selected.push(described.selected);
		}
		review.push(...described.review);
		for (const agent of described.outOfScopeAgents) {
			otherAgents.set(agent, (otherAgents.get(agent) ?? 0) + 1);
		}
		if (!described.selected && described.review.length === 0 && described.outOfScopeAgents.size === 0) {
			notYours++;
		}
	}
	lines.push(selected.length > 0 ? 'Selected:' : 'Selected: nothing', ...selected);
	if (review.length > 0) {
		lines.push('Review:', ...review);
	}
	if (otherAgents.size > 0) {
		const parts = [...otherAgents].map(([agent, count]) => `${agent} (${count} path(s))`);
		lines.push(`Other agents of this session, not in scope: ${parts.join(', ')}`);
	}
	const tail = [`Not yours: ${notYours} path(s).`];
	if (view.staged.length > 0) {
		tail.push(`Staged by others: ${view.staged.length} path(s), left staged.`);
	}
	if (view.skipped.length > 0) {
		tail.push(`Skipped: ${view.skipped.join(', ')} (submodule or nested repository).`);
	}
	lines.push(tail.join(' '));
	return lines.join('\n');
}

/** 展示需要关注的文件（部分选中或需复核） */
export function renderDraftShow(view: DraftReportView, target: SelectionTarget | string | undefined): string {
	const files =
		target === undefined
			? view.files.filter((file) => needsAttention(file))
			: matchFiles(view.files, typeof target === 'string' ? target : (target.path ?? ''));
	if (files.length === 0) {
		return 'Nothing is partially selected or needs review.';
	}
	return files.map((file) => renderFile(file)).join('\n\n');
}
