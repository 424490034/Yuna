/** 补丁解析与文本应用纯核心：统一差异先规范化为 DSH 补丁语法，再交给官方解析器。 */

import {
	applyHunks,
	parsePatch,
	type PatchHunk,
} from '@deepseek-ai/dsh-fs-patch';

/** 应用补丁后的纯文本结果 */
export type DshPatchApplyResult =
	| { ok: true; after: string }
	| { ok: false; error: string };

/** 把标准统一差异规范化为官方批量补丁语法 */
function normalizeUnifiedPatch(patch: string): string {
	if (patch.trimStart().startsWith('*** Begin Patch')) {
		return patch;
	}
	const lines = patch.replace(/\r\n?/g, '\n').split('\n');
	while (lines.length > 0 && lines[lines.length - 1] === '') {
		lines.pop();
	}
	const output = ['*** Begin Patch', '*** Update File: patch-target'];
	let inHunks = false;
	let sawHunk = false;
	for (const line of lines) {
		const hunkHeader = /^@@\s+-\d+(?:,\d+)?\s+\+\d+(?:,\d+)?\s+@@/.test(line);
		if (hunkHeader) {
			output.push('@@');
			inHunks = true;
			sawHunk = true;
			continue;
		}
		if (!inHunks) {
			continue;
		}
		if (line.startsWith('\\ No newline at end of file')) {
			continue;
		}
		if (line === '' || line.startsWith(' ') || line.startsWith('+') || line.startsWith('-')) {
			output.push(line);
			continue;
		}
		throw new Error(`无效的统一差异行: ${line}`);
	}
	if (!sawHunk) {
		throw new Error('未找到有效的补丁块');
	}
	output.push('*** End Patch');
	return output.join('\n');
}

/** 解析单文件更新补丁并把需要应用的块交给官方文本应用器 */
export function parseApplyPatchHunks(patch: string, reverse = false): PatchHunk[] {
	const operations = parsePatch(normalizeUnifiedPatch(patch));
	if (operations.length !== 1 || operations[0]?.kind !== 'update') {
		throw new Error('仅支持单文件更新补丁');
	}
	const hunks = operations[0].hunks;
	if (hunks.length === 0) {
		throw new Error('未找到有效的补丁块');
	}
	if (!reverse) {
		return hunks;
	}
	return hunks.map((hunk) => ({
		...hunk,
		oldLines: hunk.newLines,
		newLines: hunk.oldLines,
	}));
}

/** 在 LF 规范化文本上应用补丁，并把结构化失败收敛为可读错误 */
export function applyDshPatchText(before: string, hunks: readonly PatchHunk[]): DshPatchApplyResult {
	const applied = applyHunks(before, hunks);
	if (applied.ok) {
		return { ok: true, after: applied.after };
	}
	const failure = applied.failure;
	return {
		ok: false,
		error: `补丁块（第 ${failure.hunkLineNumber} 行）匹配失败: ${failure.stage}`,
	};
}
