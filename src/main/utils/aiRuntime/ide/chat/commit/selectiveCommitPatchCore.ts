/**
 * 提交补丁渲染：文本改动走逐字补丁；整体改动优先原生 git diff，
 * 原生失败且存在文本快照时回退逐字补丁，并可在 HEAD 前移时定位冲突路径。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import type { SelectedChange } from './selectiveDraft';
import { formatTextPatch } from './selectivePatchCore';
import { runGitText, type GitResult } from './selectiveRepoCore';

/** git 差异执行器（缺省原生 git；测试可注入失败以验证回退） */
export type DiffRunner = (root: string, args: readonly string[]) => Promise<GitResult>;

/** 单条选中改动的补丁渲染入参 */
export interface RenderChangePatchInput {
	root: string;
	head: string | null;
	change: SelectedChange;
	diffRunner?: DiffRunner;
}

/** 从文本快照回退渲染补丁；无快照时返回空串 */
function fallbackPatch(change: Extract<SelectedChange, { kind: 'whole' }>): string {
	if (change.before === undefined && change.after === undefined) {
		return '';
	}
	return formatTextPatch(change.path, change.before ?? null, change.after ?? null);
}

/**
 * 渲染单条选中改动的补丁。
 * 文本改动直接渲染；整体改动调用原生 git diff，失败或空输出时回退逐字补丁。
 */
export async function renderChangePatch(input: RenderChangePatchInput): Promise<string> {
	const { change } = input;
	if (change.kind === 'text') {
		return formatTextPatch(change.path, change.before, change.after);
	}
	const args =
		change.added || input.head === null
			? ['diff', '--no-index', '--binary', '--', '/dev/null', change.path]
			: ['diff', '--binary', input.head, '--', change.path];
	const run = input.diffRunner ?? runGitText;
	const result = await run(input.root, args);
	if (!result.ok && result.exitCode !== 1) {
		const patched = fallbackPatch(change);
		if (patched) {
			return patched;
		}
		// info diff --no-index 有差异时退出码为 1，属正常态
		throw new Error(result.stderr || `git diff failed for ${change.path}`);
	}
	if (!result.stdout.trim()) {
		const patched = fallbackPatch(change);
		if (patched.trim()) {
			return patched;
		}
	}
	return result.stdout;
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
