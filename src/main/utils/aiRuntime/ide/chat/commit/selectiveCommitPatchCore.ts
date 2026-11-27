/**
 * 提交补丁渲染：文本改动走逐字补丁；整体改动从草稿期冻结的 blob 读取并渲染，
 * 二进制或超限内容只输出冻结标记；并可在 HEAD 前移时定位冲突路径。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { changedPathsBetween, emptyTreeId, readBlobCapped, decodeText, type TreeEntry } from './selectiveBlobCore';
import type { SelectedChange } from './selectiveDraft';
import { formatDiffGitHeader, formatTextPatch, type FileState } from './selectivePatchCore';
import { runGitText, type GitResult } from './selectiveRepoCore';
import { applyToSharedIndex } from './selectiveSharedIndexCore';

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

/** 把冻结的整体文件写入私有索引 */
export async function stageWholeChanges(
	root: string,
	indexEnv: NodeJS.ProcessEnv,
	changes: readonly WholeSelectedChange[],
): Promise<void> {
	for (const change of changes) {
		const args =
			change.after === null
				? ['update-index', '--force-remove', '--', change.path]
				: ['update-index', '--add', '--cacheinfo', change.after.mode, change.after.id, change.path];
		const staged = await runGitText(root, args, indexEnv);
		if (!staged.ok) {
			throw new Error(`Could not stage frozen ${change.path}: ${staged.stderr.trim() || `exit ${staged.exitCode}`}`);
		}
	}
}

/** 共享索引条目 */
interface IndexEntry extends TreeEntry {
	stage: number;
}

/** 两个树/索引条目是否为同一内容与模式 */
function sameEntry(left: TreeEntry | null, right: TreeEntry | null): boolean {
	return left === null ? right === null : right !== null && left.mode === right.mode && left.id === right.id;
}

/** 批量读取某提交中多个路径的树条目 */
async function readTreeEntries(root: string, rev: string, paths: readonly string[]): Promise<Map<string, TreeEntry>> {
	const entries = new Map<string, TreeEntry>();
	const result = await runGitText(root, ['ls-tree', '-z', rev, '--', ...paths]);
	if (!result.ok) {
		return entries;
	}
	for (const record of result.stdout.split('\0')) {
		const tab = record.indexOf('\t');
		const [mode, , id] = tab < 0 ? [] : record.slice(0, tab).split(' ');
		if (tab >= 0 && mode && id) {
			entries.set(record.slice(tab + 1), { mode, id });
		}
	}
	return entries;
}

/** 批量读取共享索引条目（含冲突 stage） */
async function readIndexEntries(root: string, paths: readonly string[]): Promise<Map<string, IndexEntry>> {
	const entries = new Map<string, IndexEntry>();
	const result = await runGitText(root, ['ls-files', '-s', '-z', '--', ...paths]);
	if (!result.ok) {
		return entries;
	}
	for (const record of result.stdout.split('\0')) {
		const tab = record.indexOf('\t');
		const [mode, id, stage] = tab < 0 ? [] : record.slice(0, tab).split(' ');
		if (tab >= 0 && mode && id) {
			entries.set(record.slice(tab + 1), { mode, id, stage: Number(stage) || 0 });
		}
	}
	return entries;
}

/** 写入共享索引条目；index.lock 竞争时退避重试 */
async function writeIndexEntry(root: string, rel: string, entry: TreeEntry | null): Promise<void> {
	const args =
		entry === null
			? ['update-index', '--force-remove', '--', rel]
			: ['update-index', '--add', '--cacheinfo', entry.mode, entry.id, rel];
	for (let attempt = 1; attempt <= 5; attempt++) {
		const result = await runGitText(root, args);
		if (result.ok) {
			return;
		}
		const locked = /index\.lock|could not lock|Unable to create .*lock/i.test(result.stderr);
		if (!locked || attempt === 5) {
			throw new Error(`Could not update shared index for ${rel}: ${result.stderr.trim() || `exit ${result.exitCode}`}`);
		}
		await new Promise((resolve) => setTimeout(resolve, 25 * attempt));
	}
}

/** 按父树/提交树对账共享索引，保留他人已暂存内容 */
async function reconcileIndexFromTrees(
	root: string,
	parent: string | null,
	sha: string,
	paths: readonly string[],
): Promise<string[]> {
	if (paths.length === 0) {
		return [];
	}
	const [parentEntries, commitEntries, indexEntries] = await Promise.all([
		parent === null ? Promise.resolve(new Map<string, TreeEntry>()) : readTreeEntries(root, parent, paths),
		readTreeEntries(root, sha, paths),
		readIndexEntries(root, paths),
	]);
	const notes: string[] = [];
	for (const rel of paths) {
		const current = indexEntries.get(rel) ?? null;
		const committed = commitEntries.get(rel) ?? null;
		if (current && current.stage !== 0) {
			notes.push(`${rel}: its shared-index entry has unresolved conflict stages and was left as is.`);
			continue;
		}
		if (sameEntry(current, committed)) {
			continue;
		}
		const previous = parentEntries.get(rel) ?? null;
		if (!sameEntry(current, previous)) {
			notes.push(`${rel}: its shared-index entry holds someone else's staged changes and was left as is.`);
			continue;
		}
		try {
			await writeIndexEntry(root, rel, committed);
		} catch (error) {
			notes.push(error instanceof Error ? error.message : String(error));
		}
	}
	return notes;
}

/** 按提交 delta 同步共享索引；合并补丁失败时逐路径对账并归因 */
export async function syncSharedIndex(input: {
	root: string;
	gitDir: string;
	sha: string;
	parent: string | null;
}): Promise<string[]> {
	const base = input.parent ?? (await emptyTreeId(input.root, input.gitDir));
	const merged = await runGitText(input.root, ['diff', '--binary', base, input.sha]);
	if (merged.ok && merged.stdout.trim()) {
		const notes = await applyToSharedIndex(input.root, input.gitDir, input.sha, input.parent, [
			{ path: 'commit changes', patch: merged.stdout },
		]);
		if (notes.length === 0) {
			return notes;
		}
	}
	const paths = await changedPathsBetween(input.root, base, input.sha);
	return reconcileIndexFromTrees(input.root, input.parent, input.sha, paths);
}