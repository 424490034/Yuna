/**
 * gitOpsNetwork — 分支与网络类 SCM action 实现。
 *
 * 覆盖分支明细/远端分支查询、发布分支、推送拉取、合并变基及中止操作；
 * 命令统一走 gitRunCore（不经 shell），分支与 ref 入参先做安全校验。
 */

import { assertSafeBranchSegment } from './gitCore';
import { assertSafeRef } from './gitRpcReadActions';
import type { GitExtendedActionHandler } from './gitOpsRegistry';
import type { IdeGitRpcResp } from './gitRpc';
import {
	argAt,
	asBool,
	asRecord,
	asString,
	readGitAction,
	runGitAction,
	type GitActionArgs,
	type GitActionContext,
} from './gitActionKit';

/** 本地分支明细条目 */
interface BranchDetail {
	/** 分支短名 */
	name: string;
	/** 分支提交短哈希 */
	hash: string;
	/** 上游引用短名（未设置时为空串） */
	upstream: string;
	/** 最近提交时间（iso-strict） */
	date: string;
	/** 是否为当前分支 */
	current: boolean;
	/** 相对上游领先的提交数 */
	ahead: number;
	/** 相对上游落后的提交数 */
	behind: number;
}

/** 远端分支条目 */
interface RemoteBranchDetail {
	/** 远端分支短名（如 origin/main） */
	name: string;
	/** 远端名（短名首段） */
	remote: string;
	/** 分支提交短哈希 */
	hash: string;
	/** 最近提交时间（iso-strict） */
	date: string;
}

/** 分支明细返回上限（避免超大仓库一次展开过多 ahead/behind 查询） */
const MAX_BRANCH_DETAILS = 200;
/** git 格式化输出字段分隔符（0x1f） */
const FIELD_SEP = '\x1f';

/** 取末位字符串入参作为 rootKey（缺省回退上下文，保证多根路由一致） */
function effectiveContext(ctx: GitActionContext, args: GitActionArgs): GitActionContext {
	const last = args.length > 0 ? args[args.length - 1] : undefined;
	const rootKey = typeof last === 'string' ? last.trim() : '';
	return { ...ctx, rootKey: rootKey || ctx.rootKey };
}

/** 读取首位入参选项对象（缺省空对象） */
function optionsOf(args: GitActionArgs): Record<string, unknown> {
	return asRecord(argAt(args, 0));
}

/** 安全校验分支名，非法返回空串（解析 git 输出时跳过而不中断整体结果） */
function safeBranchName(name: string): string {
	try {
		return assertSafeBranchSegment(name);
	} catch {
		return '';
	}
}

/** 安全校验 ref 名，非法返回空串（解析 git 输出时跳过而不中断整体结果） */
function safeRefName(ref: string): string {
	try {
		return assertSafeRef(ref);
	} catch {
		return '';
	}
}

/** 解析 rev-list --left-right --count 输出为 ahead/behind */
function parseLeftRight(out: string): { ahead: number; behind: number } {
	const [left, right] = out.trim().split(/\s+/);
	const ahead = Number.parseInt(left ?? '', 10);
	const behind = Number.parseInt(right ?? '', 10);
	return {
		ahead: Number.isFinite(ahead) ? ahead : 0,
		behind: Number.isFinite(behind) ? behind : 0,
	};
}

/** 本地分支明细：含 upstream、提交时间与 ahead/behind */
const listBranchesDetailed: GitExtendedActionHandler = async (ctx, args) => {
	const runCtx = effectiveContext(ctx, args);
	const format =
		`--format=%(refname:short)${FIELD_SEP}%(objectname:short)${FIELD_SEP}` +
		`%(upstream:short)${FIELD_SEP}%(committerdate:iso-strict)${FIELD_SEP}%(HEAD)`;
	const read = await readGitAction(runCtx, ['for-each-ref', format, 'refs/heads']);
	if (!read.ok) {
		return read.resp;
	}
	const branches: BranchDetail[] = [];
	for (const line of read.result.stdout.split(/\r?\n/)) {
		if (!line) {
			continue;
		}
		const [name = '', hash = '', upstream = '', date = '', head = ''] = line.split(FIELD_SEP);
		if (!name) {
			continue;
		}
		branches.push({
			name,
			hash,
			upstream,
			date,
			current: head.trim() === '*',
			ahead: 0,
			behind: 0,
		});
		if (branches.length >= MAX_BRANCH_DETAILS) {
			break;
		}
	}
	for (const branch of branches) {
		if (!branch.upstream) {
			continue;
		}
		const safeBranch = safeBranchName(branch.name);
		const safeUpstream = safeRefName(branch.upstream);
		if (!safeBranch || !safeUpstream) {
			continue;
		}
		// info 单分支 ahead/behind 查询失败不影响整体列表，失败按 0/0 处理
		const counts = await readGitAction(runCtx, [
			'rev-list',
			'--left-right',
			'--count',
			`${safeBranch}...${safeUpstream}`,
		]);
		if (counts.ok) {
			const { ahead, behind } = parseLeftRight(counts.result.stdout);
			branch.ahead = ahead;
			branch.behind = behind;
		}
	}
	return { ok: true, branches };
};

/** 远端分支明细：解析短名、哈希与提交时间，跳过符号引用行 */
const listRemoteBranches: GitExtendedActionHandler = async (ctx, args) => {
	const runCtx = effectiveContext(ctx, args);
	const format =
		`--format=%(refname:short)${FIELD_SEP}%(objectname:short)${FIELD_SEP}` +
		'%(committerdate:iso-strict)';
	const read = await readGitAction(runCtx, ['branch', '-r', format]);
	if (!read.ok) {
		return read.resp;
	}
	const branches: RemoteBranchDetail[] = [];
	for (const line of read.result.stdout.split(/\r?\n/)) {
		// info 远端 HEAD 等符号引用以 "->" 呈现，不属于可操作分支
		if (!line || line.includes('->')) {
			continue;
		}
		const [name = '', hash = '', date = ''] = line.split(FIELD_SEP);
		if (!name) {
			continue;
		}
		branches.push({ name, remote: name.split('/')[0] ?? '', hash, date });
	}
	return { ok: true, branches };
};

/** 删除远端分支（网络操作） */
const deleteRemoteBranch: GitExtendedActionHandler = async (ctx, args) => {
	const runCtx = effectiveContext(ctx, args);
	const opts = optionsOf(args);
	const remote = assertSafeBranchSegment(asString(opts.remote));
	const branch = assertSafeBranchSegment(asString(opts.branch));
	return runGitAction(runCtx, ['push', remote, '--delete', branch], true);
};

/** 设置分支上游（remoteBranch 缺省沿用 branch 名） */
const setBranchUpstream: GitExtendedActionHandler = async (ctx, args) => {
	const runCtx = effectiveContext(ctx, args);
	const opts = optionsOf(args);
	const remote = assertSafeBranchSegment(asString(opts.remote));
	const branch = asString(opts.branch).trim();
	const target = asString(opts.remoteBranch).trim() || branch;
	const remoteBranch = assertSafeBranchSegment(target);
	const argv = ['branch', `--set-upstream-to=${remote}/${remoteBranch}`];
	if (branch) {
		argv.push(assertSafeBranchSegment(branch));
	}
	return runGitAction(runCtx, argv);
};

/** 解析发布远端：显式提供优先，其次 origin，最后首个远端；无远端返回 no-remote */
async function resolvePublishRemote(
	runCtx: GitActionContext,
	provided: string,
): Promise<{ ok: true; remote: string } | { ok: false; resp: IdeGitRpcResp }> {
	const explicit = provided.trim();
	if (explicit) {
		return { ok: true, remote: assertSafeBranchSegment(explicit) };
	}
	const read = await readGitAction(runCtx, ['remote']);
	if (!read.ok) {
		return { ok: false, resp: { ok: false, error: 'no-remote' } };
	}
	const remotes = read.result.stdout
		.split(/\r?\n/)
		.map((item) => item.trim())
		.filter(Boolean);
	const picked = remotes.includes('origin') ? 'origin' : remotes[0];
	if (!picked) {
		return { ok: false, resp: { ok: false, error: 'no-remote' } };
	}
	return { ok: true, remote: assertSafeBranchSegment(picked) };
}

/** 发布当前/指定分支并建立上游（网络操作） */
const publishBranch: GitExtendedActionHandler = async (ctx, args) => {
	const runCtx = effectiveContext(ctx, args);
	const opts = optionsOf(args);
	let branch = asString(opts.branch).trim();
	if (!branch) {
		const head = await readGitAction(runCtx, ['symbolic-ref', '-q', '--short', 'HEAD']);
		if (!head.ok) {
			return head.resp;
		}
		branch = head.result.stdout.trim();
	}
	const safeBranch = assertSafeBranchSegment(branch);
	const resolved = await resolvePublishRemote(runCtx, asString(opts.remote));
	if (!resolved.ok) {
		return resolved.resp;
	}
	return runGitAction(runCtx, ['push', '-u', resolved.remote, safeBranch], true);
};

/** 推送到指定远端（禁止裸 --force，仅支持 --force-with-lease） */
const pushTo: GitExtendedActionHandler = async (ctx, args) => {
	const runCtx = effectiveContext(ctx, args);
	const opts = optionsOf(args);
	const remote = assertSafeBranchSegment(asString(opts.remote));
	const branch = asString(opts.branch).trim();
	const argv = ['push'];
	if (asBool(opts.forceWithLease)) {
		argv.push('--force-with-lease');
	}
	if (asBool(opts.setUpstream)) {
		argv.push('--set-upstream');
	}
	if (asBool(opts.tags)) {
		argv.push('--tags');
	}
	argv.push(remote);
	if (branch) {
		argv.push(assertSafeBranchSegment(branch));
	}
	return runGitAction(runCtx, argv, true);
};

/** 从指定远端拉取（rebase 缺省关闭） */
const pullFrom: GitExtendedActionHandler = async (ctx, args) => {
	const runCtx = effectiveContext(ctx, args);
	const opts = optionsOf(args);
	const remote = assertSafeBranchSegment(asString(opts.remote));
	const branch = asString(opts.branch).trim();
	const argv = ['pull', asBool(opts.rebase) ? '--rebase' : '--no-rebase', remote];
	if (branch) {
		argv.push(assertSafeBranchSegment(branch));
	}
	return runGitAction(runCtx, argv, true);
};

/** 合并指定 ref */
const merge: GitExtendedActionHandler = async (ctx, args) => {
	const runCtx = effectiveContext(ctx, args);
	const ref = assertSafeRef(asString(optionsOf(args).ref));
	return runGitAction(runCtx, ['merge', '--no-edit', ref]);
};

/** 变基到指定 ref */
const rebase: GitExtendedActionHandler = async (ctx, args) => {
	const runCtx = effectiveContext(ctx, args);
	const ref = assertSafeRef(asString(optionsOf(args).ref));
	return runGitAction(runCtx, ['rebase', ref]);
};

/** 查询两个引用的合并基提交（无共同祖先返回结构化错误码 no-merge-base） */
const mergeBaseRef: GitExtendedActionHandler = async (ctx, args) => {
	const runCtx = effectiveContext(ctx, args);
	const opts = optionsOf(args);
	const a = assertSafeRef(asString(opts.a));
	const b = assertSafeRef(asString(opts.b));
	const read = await readGitAction(runCtx, ['merge-base', a, b]);
	if (read.ok) {
		// info 首行为合并基 sha（merge-base 成功时必有输出）
		return { ok: true, sha: read.result.stdout.split(/\r?\n/)[0]?.trim() ?? '' };
	}
	// info 退出码 1 且无输出是 merge-base「无共同祖先」的固定语义，其余失败透传原始响应
	if (read.resp.exitCode === 1 && !read.resp.stdout && !read.resp.stderr) {
		return { ok: false, code: 'no-merge-base' };
	}
	return read.resp;
};

/** 生成中止类 action（merge/rebase/cherry-pick/revert） */
function abortHandler(command: string): GitExtendedActionHandler {
	return async (ctx, args) => {
		const runCtx = effectiveContext(ctx, args);
		return runGitAction(runCtx, [command, '--abort']);
	};
}

/** 分支/网络类 action 注册表 */
export const gitOpsNetworkHandlers: Record<string, GitExtendedActionHandler> = {
	'git:listBranchesDetailed': listBranchesDetailed,
	'git:listRemoteBranches': listRemoteBranches,
	'git:deleteRemoteBranch': deleteRemoteBranch,
	'git:setBranchUpstream': setBranchUpstream,
	'git:publishBranch': publishBranch,
	'git:pushTo': pushTo,
	'git:pullFrom': pullFrom,
	'git:merge': merge,
	'git:rebase': rebase,
	'git:mergeBaseRef': mergeBaseRef,
	'git:mergeAbort': abortHandler('merge'),
	'git:rebaseAbort': abortHandler('rebase'),
	'git:cherryPickAbort': abortHandler('cherry-pick'),
	'git:revertAbort': abortHandler('revert'),
};
