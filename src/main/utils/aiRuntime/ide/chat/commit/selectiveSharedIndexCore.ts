/**
 * 提交后共享索引同步：把本次补丁应用到共享索引，避免已提交路径显示为暂存反向改动，
 * 同时保留他人已暂存的内容与工作区不动。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { runGitText } from './selectiveRepoCore';

/** 把提交补丁应用到共享索引，返回保留他人暂存内容的路径说明 */
export async function applyToSharedIndex(
	root: string,
	gitDir: string,
	sha: string,
	parent: string | null,
	patches: ReadonlyArray<{ path: string; patch: string }>,
): Promise<string[]> {
	const notes: string[] = [];
	const sharedIndex = path.join(gitDir, 'index');
	const hasIndex = await fs
		.stat(sharedIndex)
		.then(() => true)
		.catch(() => false);
	if (parent === null && !hasIndex) {
		// info 新仓库可能还没有索引：用根提交的树初始化（补丁应用需要 HEAD 基线）
		const seed = await runGitText(root, ['read-tree', sha]);
		if (!seed.ok) {
			throw new Error(seed.stderr || 'git read-tree failed');
		}
		return notes;
	}
	for (const entry of patches) {
		const file = path.join(gitDir, `selective-index-${Date.now().toString(36)}.patch`);
		await fs.writeFile(file, entry.patch, 'utf8');
		try {
			const applied = await runGitText(root, ['apply', '--cached', '--whitespace=nowarn', '--binary', file]);
			if (applied.ok) {
				continue;
			}
			const reversed = await runGitText(root, ['apply', '--cached', '--reverse', '--check', file]);
			if (reversed.ok) {
				continue;
			}
			notes.push(`${entry.path}: its shared-index entry holds someone else's staged changes and was left as is.`);
		} finally {
			await fs.rm(file, { force: true });
		}
	}
	return notes;
}
