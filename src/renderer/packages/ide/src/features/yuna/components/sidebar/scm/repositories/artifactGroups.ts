/**
 * 仓库工件结果解析 — 将 git 通道返回值转换为视图分组。
 *
 * 所有响应均为宽松形状：字段缺失时按空值降级，避免单个通道失败拖垮整组渲染。
 */

import type { ScmArtifactItem, ScmArtifactGroupId, ScmRepositoryArtifactGroup } from './types';

/** 分支列表响应 */
export interface GitBranchListResult {
	/** 是否成功 */
	ok?: boolean;
	/** 失败原因 */
	error?: string;
	/** 分支行 */
	branches?: Array<{
		name?: string;
		hash?: string;
		upstream?: string;
		date?: string;
		current?: boolean;
	}>;
}

/** 远端分支列表响应 */
export interface GitRemoteBranchListResult {
	/** 是否成功 */
	ok?: boolean;
	/** 失败原因 */
	error?: string;
	/** 远端分支行 */
	branches?: Array<{
		name?: string;
		remote?: string;
		hash?: string;
		date?: string;
	}>;
}

/** 标签列表响应 */
export interface GitTagListResult {
	/** 是否成功 */
	ok?: boolean;
	/** 失败原因 */
	error?: string;
	/** 标签行 */
	tags?: Array<{
		name?: string;
		hash?: string;
		date?: string;
		subject?: string;
	}>;
}

/** 储藏列表响应 */
export interface GitStashListResult {
	/** 是否成功 */
	ok?: boolean;
	/** 失败原因 */
	error?: string;
	/** 储藏行 */
	items?: Array<{
		index?: number;
		ref?: string;
		date?: string;
		message?: string;
	}>;
}

/** 工作树列表响应 */
export interface GitWorktreeListResult {
	/** 是否成功 */
	ok?: boolean;
	/** 失败原因 */
	error?: string;
	/** 工作树行 */
	worktrees?: Array<{
		path?: string;
		head?: string;
		branch?: string;
		detached?: boolean;
	}>;
}

/** 五个通道的原始响应集合 */
export interface ScmArtifactResponses {
	/** 本地分支 */
	branches: GitBranchListResult | null;
	/** 远端分支 */
	remoteBranches: GitRemoteBranchListResult | null;
	/** 标签 */
	tags: GitTagListResult | null;
	/** 储藏 */
	stashes: GitStashListResult | null;
	/** 工作树 */
	worktrees: GitWorktreeListResult | null;
}

/** 分组展示顺序与标题文案 */
const GROUP_TITLES: ReadonlyArray<{ id: ScmArtifactGroupId; labelKey: string }> = [
	{ id: 'branches', labelKey: 'scm.repos.group.branches' },
	{ id: 'remoteBranches', labelKey: 'scm.repos.group.remoteBranches' },
	{ id: 'tags', labelKey: 'scm.repos.group.tags' },
	{ id: 'stashes', labelKey: 'scm.repos.group.stashes' },
	{ id: 'worktrees', labelKey: 'scm.repos.group.worktrees' },
];

/** 判断失败原因是否为「非 git 仓库」（此类根应静默跳过） */
export function isNotRepositoryError(error?: string): boolean {
	if (!error) {
		return false;
	}
	const text = error.toLowerCase();
	return (
		text.includes('not a git repository') ||
		text.includes('not-a-repository') ||
		text.includes('notrepo') ||
		text.includes('no-repository')
	);
}

/** 解析储藏序号（ref 形如 stash@{0}，缺失时回退 0） */
export function readStashIndex(item: ScmArtifactItem): number {
	const source = item.ref ?? item.label;
	const match = /@\{(\d+)\}/.exec(source);
	if (!match) {
		return 0;
	}
	const index = Number(match[1]);
	return Number.isFinite(index) ? index : 0;
}

/** 本地分支条目 */
function mapBranches(result: GitBranchListResult | null): ScmArtifactItem[] {
	return (result?.branches ?? [])
		.filter((row) => Boolean(row.name))
		.map((row) => ({
			id: `branch:${row.name}`,
			label: row.name ?? '',
			description: row.upstream,
			current: row.current === true,
			ref: row.name,
			hash: row.hash,
			date: row.date,
		}));
}

/** 远端分支条目 */
function mapRemoteBranches(result: GitRemoteBranchListResult | null): ScmArtifactItem[] {
	return (result?.branches ?? [])
		.filter((row) => Boolean(row.name))
		.map((row) => ({
			id: `remote:${row.name}`,
			label: row.name ?? '',
			description: row.remote,
			ref: row.name,
			hash: row.hash,
			date: row.date,
		}));
}

/** 标签条目 */
function mapTags(result: GitTagListResult | null): ScmArtifactItem[] {
	return (result?.tags ?? [])
		.filter((row) => Boolean(row.name))
		.map((row) => ({
			id: `tag:${row.name}`,
			label: row.name ?? '',
			description: row.subject,
			ref: row.name,
			hash: row.hash,
			date: row.date,
			message: row.subject,
		}));
}

/** 储藏条目 */
function mapStashes(result: GitStashListResult | null): ScmArtifactItem[] {
	return (result?.items ?? []).map((row, position) => {
		const index = typeof row.index === 'number' ? row.index : position;
		const ref = row.ref ?? `stash@{${index}}`;
		return {
			id: `stash:${index}`,
			label: ref,
			description: row.message,
			ref,
			date: row.date,
			message: row.message,
		};
	});
}

/** 工作树条目 */
function mapWorktrees(result: GitWorktreeListResult | null): ScmArtifactItem[] {
	return (result?.worktrees ?? [])
		.filter((row) => Boolean(row.path))
		.map((row) => ({
			id: `worktree:${row.path}`,
			label: row.path ?? '',
			description: row.branch || (row.detached ? 'detached' : ''),
			ref: row.branch,
			hash: row.head,
		}));
}

/** 组装固定顺序的工件分组 */
export function buildRepositoryArtifactGroups(responses: ScmArtifactResponses): ScmRepositoryArtifactGroup[] {
	const itemsById: Record<ScmArtifactGroupId, ScmArtifactItem[]> = {
		branches: mapBranches(responses.branches),
		remoteBranches: mapRemoteBranches(responses.remoteBranches),
		tags: mapTags(responses.tags),
		stashes: mapStashes(responses.stashes),
		worktrees: mapWorktrees(responses.worktrees),
	};
	return GROUP_TITLES.map((group) => ({
		id: group.id,
		labelKey: group.labelKey,
		items: itemsById[group.id],
	}));
}
