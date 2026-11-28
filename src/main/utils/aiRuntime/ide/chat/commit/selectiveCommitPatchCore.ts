/**
 * 提交补丁渲染：文本改动走逐字补丁；整体改动从草稿期冻结的 blob 读取并渲染，
 * 二进制或超限内容只输出冻结标记；并可在 HEAD 前移时定位冲突路径。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { readBlobCapped, decodeText, type TreeEntry } from './selectiveBlobCore';
import type { SelectedChange } from './selectiveDraft';
import { formatDiffGitHeader, formatTextPatch, type FileState } from './selectivePatchCore';
import { runGitText, type GitResult } from './selectiveRepoCore';

/** 冻结整体文件的选中项 */
export type WholeSelectedChange = Extract<SelectedChange, { kind: 'whole' }>;

/** git 差异执行器（保留注入点；整体文件已冻结为 blob，不再重算工作区 diff） */
export type DiffRunner = (root: string, args: readonly string[]) => Promise<GitResult>;

/** 单条选中改动的补丁渲染入参 */
export interface RenderChangePatchInput {
	root: string;
	head: string | null;
	change: SelectedChange;
	diffRunner?: DiffRunner;
}

/** 读取冻结 blob 的文本；超限、二进制或读取失败返回 undefined */
async function frozenText(root: string, state: { id: string } | null): Promise<string | undefined> {
	if (!state) {
		return '';
	}
	const bytes = await readBlobCapped(root, state.id);
	return bytes === null ? undefined : decodeText(bytes);
}

/** 渲染整体文件补丁：文本可读时按冻结 blob 内容渲染，否则输出冻结标记 */
async function renderWholePatch(root: string, change: Extract<SelectedChange, { kind: 'whole' }>): Promise<string> {
	const beforeText = await frozenText(root, change.before);
	const afterText = await frozenText(root, change.after);
	if (beforeText === undefined || afterText === undefined) {
		return `${formatDiffGitHeader(change.path, change.path)}\n(whole-file change; content frozen at draft time)\n`;
	}
	const before: FileState | null = change.before ? { text: beforeText, mode: change.before.mode } : null;
	const after: FileState | null = change.after ? { text: afterText, mode: change.after.mode } : null;
	return formatTextPatch(change.path, before, after);
}

/** 渲染单条选中改动的补丁 */
export async function renderChangePatch(input: RenderChangePatchInput): Promise<string> {
	if (input.change.kind === 'text') {
		return formatTextPatch(input.change.path, input.change.before, input.change.after);
	}
	return renderWholePatch(input.root, input.change);
}

/** 在独立索引中逐条检查补丁与当前 HEAD 的冲突，返回冲突路径 */
export async function findConflictPaths(input: {
	root: string;
	gitDir: string;
	head: string;
	patches: ReadonlyArray<{ path: string; patch: string }>;
}): Promise<string[]> {
	const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
	const indexFile = path.join(input.gitDir, `selective-conflict-${stamp}.index`);
	const env = { GIT_INDEX_FILE: indexFile };
	const patchFiles: string[] = [];
	const blocked: string[] = [];
	try {
		const seeded = await runGitText(input.root, ['read-tree', input.head], env);
		if (!seeded.ok) {
			return [];
		}
		for (const entry of input.patches) {
			const file = path.join(input.gitDir, `selective-conflict-${stamp}-${patchFiles.length}.patch`);
			await fs.writeFile(file, entry.patch, 'utf8');
			patchFiles.push(file);
			// info --check 不写入索引，每条补丁都相对当前 HEAD 独立检查
			const check = await runGitText(input.root, ['apply', '--cached', '--check', '--binary', file], env);
			if (!check.ok) {
				blocked.push(entry.path);
			}
		}
		return blocked;
	} finally {
		await fs.rm(indexFile, { force: true });
		for (const file of patchFiles) {
			await fs.rm(file, { force: true });
		}
	}
}

/** 当前 HEAD 是否仍是冻结前状态 */
export function matchesFrozenEntry(entry: TreeEntry | null, before: WholeSelectedChange['before']): boolean {
	return before === null ? entry === null : entry !== null && entry.mode === before.mode && entry.id === before.id;
}
