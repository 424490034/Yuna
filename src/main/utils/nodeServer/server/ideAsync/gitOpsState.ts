/**
 * gitOpsState — 仓库操作状态域 action。
 *
 * 提供仓库当前分支/HEAD/上游同步状态与进行中的合并、变基、拣选、还原操作探测，
 * 以及继续/中止这些操作的执行入口；由 gitOpsRegistry 统一注册。
 */

import fs from 'node:fs/promises';
import { runGit, readableError } from './gitRunCore';
import { argAt, asRecord, asString, runGitAction, type GitActionArgs, type GitActionContext } from './gitActionKit';
import type { IdeGitRpcResp } from './gitRpc';
import type { GitExtendedActionHandler } from './gitOpsRegistry';

/** 仓库进行中的操作状态 */
export type GitRepoOperationState =
	| 'merge'
	| 'rebase-merge'
	| 'rebase-apply'
	| 'cherry-pick'
	| 'revert'
	| 'none';

/** 读取动作选项对象（选项对象固定位于 args[0]） */
function readOptions(args: GitActionArgs): Record<string, unknown> {
	return asRecord(argAt(args, 0));
}

/** 解析执行用的 rootKey：选项显式值优先，其次末位入参，最后回退上下文 */
function resolveRootKey(ctx: GitActionContext, args: GitActionArgs): string {
	const fromOptions = asString(readOptions(args).rootKey);
	const fromArgs = asString(argAt(args, args.length - 1));
	return fromOptions || fromArgs || ctx.rootKey || '';
}

/** 判断路径是否存在 */
async function pathExists(target: string): Promise<boolean> {
	try {
		await fs.access(target);
		return true;
	} catch {
		return false;
	}
}

/** 判断路径是否为目录（lstat 优先，失败时以可访问性兜底） */
async function pathIsDirectory(target: string): Promise<boolean> {
	try {
		const stat = await fs.lstat(target);
		if (stat.isDirectory()) {
			return true;
		}
	} catch {
		// 路径缺失时继续走可访问性判断
	}
	try {
		await fs.access(target);
		return true;
	} catch {
		return false;
	}
}

/** 按优先级探测进行中的操作：merge > rebase-merge > rebase-apply > cherry-pick > revert */
export async function detectOperationState(gitDir: string): Promise<GitRepoOperationState> {
	if (await pathExists(`${gitDir}/MERGE_HEAD`)) {
		return 'merge';
	}
	if (await pathIsDirectory(`${gitDir}/rebase-merge`)) {
		return 'rebase-merge';
	}
	if (await pathIsDirectory(`${gitDir}/rebase-apply`)) {
		return 'rebase-apply';
	}
	if (await pathExists(`${gitDir}/CHERRY_PICK_HEAD`)) {
		return 'cherry-pick';
	}
	if (await pathExists(`${gitDir}/REVERT_HEAD`)) {
		return 'revert';
	}
	return 'none';
}

/** 读取仓库绝对 git 目录（非仓库返回空串） */
async function readGitDir(ctx: GitActionContext, rootKey: string): Promise<string> {
	const r = await runGit(ctx.cwd, ['rev-parse', '--absolute-git-dir'], { rootKey });
	return r.ok ? r.stdout.trim() : '';
}

/** 读取当前分支（detached 时为空串） */
async function readBranch(ctx: GitActionContext, rootKey: string): Promise<string> {
	const r = await runGit(ctx.cwd, ['symbolic-ref', '-q', '--short', 'HEAD'], { rootKey });
	return r.ok ? r.stdout.trim() : '';
}

/** 读取 HEAD 提交信息：是否已有提交与提交 SHA */
async function readHead(
	ctx: GitActionContext,
	rootKey: string,
): Promise<{ hasHead: boolean; headSha: string }> {
	const r = await runGit(ctx.cwd, ['rev-parse', '--verify', 'HEAD'], { rootKey });
	return { hasHead: r.ok, headSha: r.ok ? r.stdout.trim() : '' };
}

/** 读取上游分支全名（无上游时为空串） */
async function readUpstream(ctx: GitActionContext, rootKey: string): Promise<string> {
	const r = await runGit(ctx.cwd, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'], {
		rootKey,
	});
	return r.ok ? r.stdout.trim() : '';
}

/** 将计数字符串收窄为非负整数（非法值回退 0） */
function parseCount(value: string): number {
	const n = Number(value);
	return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
}

/** 读取相对上游的领先/落后提交数（读取失败回退 0/0） */
async function readAheadBehind(
	ctx: GitActionContext,
	rootKey: string,
): Promise<{ ahead: number; behind: number }> {
	const r = await runGit(ctx.cwd, ['rev-list', '--left-right', '--count', 'HEAD...@{upstream}'], { rootKey });
	if (!r.ok) {
		return { ahead: 0, behind: 0 };
	}
	const [left = '', right = ''] = r.stdout.trim().split(/\s+/);
	return { ahead: parseCount(left), behind: parseCount(right) };
}

/** 读取变基进行中的提交信息（rebase-merge 专用，读取失败为空串） */
async function readRebaseCommitMessage(gitDir: string, state: GitRepoOperationState): Promise<string> {
	if (state !== 'rebase-merge') {
		return '';
	}
	try {
		const raw = await fs.readFile(`${gitDir}/rebase-merge/message`, 'utf-8');
		return raw.trim();
	} catch {
		return '';
	}
}

/** git:repoState — 汇总分支、HEAD、上游同步与进行中操作状态 */
async function repoState(ctx: GitActionContext, args: GitActionArgs): Promise<IdeGitRpcResp> {
	const rootKey = resolveRootKey(ctx, args);
	const dirRes = await runGit(ctx.cwd, ['rev-parse', '--absolute-git-dir'], { rootKey });
	const gitDir = dirRes.ok ? dirRes.stdout.trim() : '';
	if (!gitDir) {
		return { ok: false, error: 'not-a-repo', message: readableError(dirRes.stderr) };
	}
	const state = await detectOperationState(gitDir);
	const branch = await readBranch(ctx, rootKey);
	const { hasHead, headSha } = await readHead(ctx, rootKey);
	const upstream = await readUpstream(ctx, rootKey);
	const { ahead, behind } = await readAheadBehind(ctx, rootKey);
	const rebaseCommitMessage = await readRebaseCommitMessage(gitDir, state);
	return {
		ok: true,
		branch,
		headSha,
		hasHead,
		isDetached: !branch,
		upstream,
		ahead,
		behind,
		state,
		rebaseCommitMessage,
	};
}

/** 解析当前操作状态（非仓库返回 null） */
async function readOperationState(
	ctx: GitActionContext,
	rootKey: string,
): Promise<GitRepoOperationState | null> {
	const gitDir = await readGitDir(ctx, rootKey);
	return gitDir ? detectOperationState(gitDir) : null;
}

/** git:continueOperation — 按当前操作状态继续执行 */
async function continueOperation(ctx: GitActionContext, args: GitActionArgs): Promise<IdeGitRpcResp> {
	const rootKey = resolveRootKey(ctx, args);
	const state = await readOperationState(ctx, rootKey);
	const execCtx: GitActionContext = { ...ctx, rootKey };
	switch (state) {
		case 'merge':
			return runGitAction(execCtx, ['commit', '--no-edit']);
		case 'rebase-merge':
		case 'rebase-apply':
			return runGitAction(execCtx, ['rebase', '--continue']);
		case 'cherry-pick':
			return runGitAction(execCtx, ['cherry-pick', '--continue']);
		case 'revert':
			return runGitAction(execCtx, ['revert', '--continue']);
		default:
			return { ok: false, error: 'no-operation-in-progress' };
	}
}

/** git:abortOperation — 按当前操作状态中止并恢复 */
async function abortOperation(ctx: GitActionContext, args: GitActionArgs): Promise<IdeGitRpcResp> {
	const rootKey = resolveRootKey(ctx, args);
	const state = await readOperationState(ctx, rootKey);
	const execCtx: GitActionContext = { ...ctx, rootKey };
	switch (state) {
		case 'merge':
			return runGitAction(execCtx, ['merge', '--abort']);
		case 'rebase-merge':
		case 'rebase-apply':
			return runGitAction(execCtx, ['rebase', '--abort']);
		case 'cherry-pick':
			return runGitAction(execCtx, ['cherry-pick', '--abort']);
		case 'revert':
			return runGitAction(execCtx, ['revert', '--abort']);
		default:
			return { ok: false, error: 'no-operation-in-progress' };
	}
}

/** 仓库操作状态域 action 注册表 */
export const gitOpsStateHandlers: Record<string, GitExtendedActionHandler> = {
	'git:repoState': repoState,
	'git:continueOperation': continueOperation,
	'git:abortOperation': abortOperation,
};
