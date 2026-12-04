/**
 * 选择性提交 hunk 校验：真正提交前检查文本变更选中行的索引、边界与重叠。
 *
 * 整文件变更没有行归属，保持原有整体提交流程；文本变更一旦选中非法行，
 * 立即拒绝提交，避免只提交一部分内容。
 */

import { toLines } from './selectiveAttributionCore';
import type { Draft, FileChange } from './selectiveDraft';

/** 单侧行区间校验入参 */
interface LineRangeInput {
	path: string;
	side: 'old' | 'new';
	start: number;
	count: number;
	total: number;
}

/** 校验区间是否落在给定行数内 */
function assertLineRange(input: LineRangeInput): void {
	const { path, side, start, count, total } = input;
	if (!Number.isInteger(start) || !Number.isInteger(count) || start < 0 || count < 0 || start + count > total) {
		const label = side === 'old' ? 'HEAD' : 'worktree';
		throw new Error(
			`Invalid hunk selection in ${path}: ${side} line range [${start}, ${start + count}) is outside the ${label} text (${total} lines).`,
		);
	}
}

/** 校验单个文件的文本行选择 */
export function validateFileHunkSelection(file: FileChange): void {
	// info 无行归属的整文件改动保持原有整体提交行为
	if (!file.attribution || file.selected.size === 0) {
		return;
	}
	const opCount = file.attribution.ops.length;
	const selected = [...file.selected].sort((left, right) => left - right);
	for (const id of selected) {
		if (!Number.isInteger(id) || id < 0 || id >= opCount) {
			throw new Error(
				`Invalid hunk selection in ${file.path}: change line index ${id} is out of range (0-${opCount - 1}).`,
			);
		}
	}
	const headLines = toLines(file.head);
	const workLines = toLines(file.work);
	const selectedIds = new Set(selected);
	const hunks = file.attribution.hunks.filter((hunk) => hunk.ops.some((op) => selectedIds.has(op.id)));
	for (const hunk of hunks) {
		assertLineRange({
			path: file.path,
			side: 'old',
			start: hunk.headStart,
			count: hunk.headCount,
			total: headLines.length,
		});
		assertLineRange({
			path: file.path,
			side: 'new',
			start: hunk.workStart,
			count: hunk.workCount,
			total: workLines.length,
		});
	}
	const ordered = [...hunks].sort(
		(left, right) => left.headStart - right.headStart || left.workStart - right.workStart,
	);
	for (let index = 1; index < ordered.length; index++) {
		const previous = ordered[index - 1];
		const current = ordered[index];
		if (
			current.headStart < previous.headStart + previous.headCount ||
			current.workStart < previous.workStart + previous.workCount
		) {
			throw new Error(
				`Invalid hunk selection in ${file.path}: selected hunks overlap near old line ${current.headStart + 1} / new line ${current.workStart + 1}.`,
			);
		}
	}
}

/** 校验草稿中所有已选文本变更 */
export function validateDraftHunkSelection(draft: Draft): void {
	for (const file of draft.files) {
		validateFileHunkSelection(file);
	}
}
