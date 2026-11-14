/**
 * gitOpsWorkspace — 工作区类 SCM 扩展 action（worktree / submodule / 文件历史 / reflog）。
 *
 * 读操作解析容错（坏行跳过），写操作统一经 runGitAction 包装失败响应；
 * 入参约定：args[0] 为选项对象，末位字符串为 rootKey（由 gitRpc 解析进上下文）。
 */

import path from 'node:path';
import { assertSafeBranchSegment, wsRelToRepoRel } from './gitCore';
import { assertSafeRef } from './gitRpcReadActions';
import {
	argAt,
	asBool,
	asNumber,
	asRecord,
	asString,
	assertSafeRel,
	readGitAction,
	runGitAction,
	type GitActionArgs,
	type GitActionContext,
} from './gitActionKit';
import type { GitExtendedActionHandler } from './gitOpsRegistry';
import type { IdeGitRpcResp } from './gitRpc';

/** 文件历史与 reflog 的默认条数 */
const LIMIT_DEFAULT = 50;
/** 文件历史与 reflog 的最小条数 */
const LIMIT_MIN = 1;
/** 文件历史与 reflog 的最大条数 */
const LIMIT_MAX = 200;

/** worktree 条目 */
export interface WorktreeEntry {
	/** 工作树绝对路径 */
	path: string;
	/** 当前指向的提交 */
	head: string;
	/** 检出分支短名（detached 时为空） */
	branch: string;
	/** 是否裸仓库 */
	bare: boolean;
	/** 是否游离 HEAD */
	detached: boolean;
	/** 是否被锁定 */
	locked: boolean;
	/** 是否可清理（目录缺失） */
	prunable: boolean;
}

/** submodule 条目 */
export interface SubmoduleEntry {
	/** 当前登记提交 */
	sha: string;
	/** 子模块路径 */
	path: string;
	/** 状态首字符：空格=一致 / -=未初始化 / +=提交不一致 / U=冲突 */
	state: string;
}

/** 文件历史提交 */
export interface FileHistoryCommit {
	hash: string;
	author: string;
	/** 作者时间（ISO 8601） */
	date: string;
	subject: string;
}

/** reflog 条目 */
export interface ReflogEntry {
	hash: string;
	/** reflog 选择器（如 HEAD@{3}） */
	selector: string;
	author: string;
	/** 记录时间（ISO 8601） */
	date: string;
	subject: string;
}

/** 次数收敛到 [LIMIT_MIN, LIMIT_MAX]，缺省 LIMIT_DEFAULT */
function clampLimit(value: unknown): number {
	const n = Math.floor(asNumber(value, LIMIT_DEFAULT));
	return Math.min(LIMIT_MAX, Math.max(LIMIT_MIN, n));
}

/** 工作树路径校验：必须为绝对路径且不含 NUL 字节 */
function assertSafeAbsPath(value: string): string {
	const n = value.trim();
	if (!n || n.includes('\0') || !path.isAbsolute(n)) {
		throw new Error('Invalid path');
	}
	return n;
}

/** 子模块路径参数：空返回空数组；非法返回 null（调用方转 invalid-path） */
function submodulePathArgs(rel: string): string[] | null {
	if (!rel) {
		return [];
	}
	try {
		return ['--', assertSafeRel(rel)];
	} catch {
		return null;
	}
}

/** 解析 worktree list --porcelain：空行分块，branch 取 refs/heads/ 之后短名 */
function parseWorktreePorcelain(stdout: string): WorktreeEntry[] {
	const out: WorktreeEntry[] = [];
	let cur: WorktreeEntry | null = null;
	for (const raw of stdout.split(/\r?\n/)) {
		const line = raw.trim();
		if (line.startsWith('worktree ')) {
			if (cur) {
				out.push(cur);
			}
			cur = {
				path: line.slice('worktree '.length),
				head: '',
				branch: '',
				bare: false,
				detached: false,
				locked: false,
				prunable: false,
			};
			continue;
		}
		if (!cur) {
			continue;
		}
		if (line.startsWith('HEAD ')) {
			cur.head = line.slice('HEAD '.length);
		} else if (line.startsWith('branch refs/heads/')) {
			cur.branch = line.slice('branch refs/heads/'.length);
		} else if (line === 'bare') {
			cur.bare = true;
		} else if (line === 'detached') {
			cur.detached = true;
		} else if (line === 'locked' || line.startsWith('locked ')) {
			cur.locked = true;
		} else if (line === 'prunable' || line.startsWith('prunable ')) {
			cur.prunable = true;
		}
	}
	if (cur) {
		out.push(cur);
	}
	return out;
}

/** 解析 submodule status --recursive：首字符状态 + 40 位 sha + 路径（剥离版本描述尾巴） */
function parseSubmoduleStatus(stdout: string): SubmoduleEntry[] {
	const out: SubmoduleEntry[] = [];
	for (const raw of stdout.split(/\r?\n/)) {
		const m = /^([ \-+U])([0-9a-f]{40})\s+(.+)$/.exec(raw);
		if (!m) {
			continue;
		}
		out.push({
			state: m[1] ?? ' ',
			sha: m[2] ?? '',
			path: (m[3] ?? '').replace(/\s+\(.*\)$/, '').trim(),
		});
	}
	return out;
}

/** 解析 log --format=%H\x1f%an\x1f%aI\x1f%s 输出（坏行跳过） */
function parseFileHistory(stdout: string): FileHistoryCommit[] {
	const out: FileHistoryCommit[] = [];
	for (const raw of stdout.split(/\r?\n/)) {
		if (!raw.trim()) {
			continue;
		}
		const parts = raw.split('\x1f');
		if (parts.length < 4 || !parts[0]) {
			continue;
		}
		out.push({
			hash: parts[0],
			author: parts[1] ?? '',
			date: parts[2] ?? '',
			subject: parts.slice(3).join('\x1f'),
		});
	}
	return out;
}

/** 解析 reflog --format=%H\x1f%gd\x1f%an\x1f%aI\x1f%gs 输出（坏行跳过） */
function parseReflog(stdout: string): ReflogEntry[] {
	const out: ReflogEntry[] = [];
	for (const raw of stdout.split(/\r?\n/)) {
		if (!raw.trim()) {
			continue;
		}
		const parts = raw.split('\x1f');
		if (parts.length < 5 || !parts[0]) {
			continue;
		}
		out.push({
			hash: parts[0],
			selector: parts[1] ?? '',
			author: parts[2] ?? '',
			date: parts[3] ?? '',
			subject: parts.slice(4).join('\x1f'),
		});
	}
	return out;
}

/** 工作树列表：worktree list --porcelain */
async function worktreeList(ctx: GitActionContext): Promise<IdeGitRpcResp> {
	const read = await readGitAction(ctx, ['worktree', 'list', '--porcelain']);
	if (!read.ok) {
		return read.resp;
	}
	return { ok: true, worktrees: parseWorktreePorcelain(read.result.stdout) };
}

/** 新增工作树：createBranch 时 -b 建分支，startPoint 作为可选起点 */
async function worktreeAdd(ctx: GitActionContext, args: GitActionArgs): Promise<IdeGitRpcResp> {
	const opts = asRecord(argAt(args, 0));
	let worktreePath: string;
	try {
		worktreePath = assertSafeAbsPath(asString(opts.path));
	} catch {
		return { ok: false, error: 'invalid-path' };
	}
	const createBranch = asBool(opts.createBranch);
	const branchRaw = asString(opts.branch).trim();
	// info 建分支必须给出分支名（否则 git 无法推定新分支）
	if (createBranch && !branchRaw) {
		return { ok: false, error: 'invalid-branch' };
	}
	let branch = '';
	if (branchRaw) {
		try {
			branch = assertSafeBranchSegment(branchRaw);
		} catch {
			return { ok: false, error: 'invalid-branch' };
		}
	}
	const startPointRaw = asString(opts.startPoint).trim();
	let startPoint = '';
	if (startPointRaw) {
		try {
			startPoint = assertSafeRef(startPointRaw);
		} catch {
			return { ok: false, error: 'invalid-ref' };
		}
	}
	const gitArgs = ['worktree', 'add'];
	if (createBranch) {
		gitArgs.push('-b', branch, worktreePath);
	} else {
		gitArgs.push(worktreePath);
	}
	if (startPoint) {
		gitArgs.push(startPoint);
	}
	return runGitAction(ctx, gitArgs);
}

/** 移除工作树：force 走 --force */
async function worktreeRemove(ctx: GitActionContext, args: GitActionArgs): Promise<IdeGitRpcResp> {
	const opts = asRecord(argAt(args, 0));
	let worktreePath: string;
	try {
		worktreePath = assertSafeAbsPath(asString(opts.path));
	} catch {
		return { ok: false, error: 'invalid-path' };
	}
	const gitArgs = ['worktree', 'remove'];
	if (asBool(opts.force)) {
		gitArgs.push('--force');
	}
	gitArgs.push(worktreePath);
	return runGitAction(ctx, gitArgs);
}

/** 子模块列表：submodule status --recursive */
async function submoduleList(ctx: GitActionContext): Promise<IdeGitRpcResp> {
	const read = await readGitAction(ctx, ['submodule', 'status', '--recursive']);
	if (!read.ok) {
		return read.resp;
	}
	return { ok: true, submodules: parseSubmoduleStatus(read.result.stdout) };
}

/** 初始化子模块：submodule init [-- <path>] */
async function submoduleInit(ctx: GitActionContext, args: GitActionArgs): Promise<IdeGitRpcResp> {
	const opts = asRecord(argAt(args, 0));
	const tail = submodulePathArgs(asString(opts.path).trim());
	if (!tail) {
		return { ok: false, error: 'invalid-path' };
	}
	return runGitAction(ctx, ['submodule', 'init', ...tail]);
}

/** 更新子模块：submodule update [--init] [--recursive] [--remote] [-- <path>] */
async function submoduleUpdate(ctx: GitActionContext, args: GitActionArgs): Promise<IdeGitRpcResp> {
	const opts = asRecord(argAt(args, 0));
	const tail = submodulePathArgs(asString(opts.path).trim());
	if (!tail) {
		return { ok: false, error: 'invalid-path' };
	}
	const gitArgs = ['submodule', 'update'];
	if (asBool(opts.init)) {
		gitArgs.push('--init');
	}
	if (asBool(opts.recursive)) {
		gitArgs.push('--recursive');
	}
	if (asBool(opts.remote)) {
		gitArgs.push('--remote');
	}
	gitArgs.push(...tail);
	return runGitAction(ctx, gitArgs);
}

/** 同步子模块地址：submodule sync [--recursive] [-- <path>] */
async function submoduleSync(ctx: GitActionContext, args: GitActionArgs): Promise<IdeGitRpcResp> {
	const opts = asRecord(argAt(args, 0));
	const tail = submodulePathArgs(asString(opts.path).trim());
	if (!tail) {
		return { ok: false, error: 'invalid-path' };
	}
	const gitArgs = ['submodule', 'sync'];
	if (asBool(opts.recursive)) {
		gitArgs.push('--recursive');
	}
	gitArgs.push(...tail);
	return runGitAction(ctx, gitArgs);
}

/** 单文件历史：log --follow（路径映射到仓库视角，次数收敛） */
async function fileHistory(ctx: GitActionContext, args: GitActionArgs): Promise<IdeGitRpcResp> {
	const opts = asRecord(argAt(args, 0));
	let repoRel: string;
	try {
		repoRel = wsRelToRepoRel(assertSafeRel(asString(opts.rel)), ctx.cwd, ctx.topLevel);
	} catch {
		return { ok: false, error: 'invalid-path' };
	}
	const limit = clampLimit(opts.limit);
	const read = await readGitAction(ctx, [
		'log',
		'--follow',
		'--format=%H%x1f%an%x1f%aI%x1f%s',
		`--max-count=${limit}`,
		'--',
		repoRel,
	]);
	if (!read.ok) {
		return read.resp;
	}
	return { ok: true, commits: parseFileHistory(read.result.stdout) };
}

/** reflog 记录：reflog --format（次数收敛） */
async function reflog(ctx: GitActionContext, args: GitActionArgs): Promise<IdeGitRpcResp> {
	const opts = asRecord(argAt(args, 0));
	const limit = clampLimit(opts.limit);
	const read = await readGitAction(ctx, [
		'reflog',
		'--format=%H%x1f%gd%x1f%an%x1f%aI%x1f%gs',
		`--max-count=${limit}`,
	]);
	if (!read.ok) {
		return read.resp;
	}
	return { ok: true, entries: parseReflog(read.result.stdout) };
}

/** 工作区类扩展 action 注册表 */
export const gitOpsWorkspaceHandlers: Record<string, GitExtendedActionHandler> = {
	'git:worktreeList': worktreeList,
	'git:worktreeAdd': worktreeAdd,
	'git:worktreeRemove': worktreeRemove,
	'git:submoduleList': submoduleList,
	'git:submoduleInit': submoduleInit,
	'git:submoduleUpdate': submoduleUpdate,
	'git:submoduleSync': submoduleSync,
	'git:fileHistory': fileHistory,
	'git:reflog': reflog,
};
