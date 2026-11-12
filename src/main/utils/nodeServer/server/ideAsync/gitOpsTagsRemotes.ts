/**
 * gitOpsTagsRemotes — SCM 标签与远端管理 action。
 *
 * 由 gitRpc 扩展 action 入口统一解析上下文与 rootKey 后委派；
 * 所有名称/引用先经白名单校验，参数以数组交给 runGit（不经 shell）。
 */

import { assertSafeBranchSegment } from './gitCore';
import { assertSafeRef } from './gitRpcReadActions';
import { runGit } from './gitRunCore';
import type { IdeGitRpcResp } from './gitRpc';
import type { GitExtendedActionHandler } from './gitOpsRegistry';
import {
	argAt,
	asBool,
	asRecord,
	asString,
	gitFailureResp,
	readGitAction,
	runGitAction,
	type GitActionArgs,
	type GitActionContext,
} from './gitActionKit';

/** 标签条目（名称 / 提交 hash / 创建时间 / 提交主题） */
interface TagEntry {
	name: string;
	hash: string;
	date: string;
	subject: string;
}

/** 远端条目（fetch/push 地址可能不同，按名称去重） */
interface RemoteEntry {
	name: string;
	fetchUrl: string;
	pushUrl: string;
}

/** 读取 options 对象（约定位于 args[0]） */
function optionsAt(args: GitActionArgs): Record<string, unknown> {
	return asRecord(argAt(args, 0));
}

/** 远端名校验：先套用分支名校验，再拒绝空白字符（remote add 不接受空格） */
function assertSafeRemoteName(name: string): string {
	const n = assertSafeBranchSegment(name);
	if (/\s/.test(n)) {
		throw new Error('Invalid remote name');
	}
	return n;
}

/** 远端地址校验：非空、不以 `-` 开头、无换行（防被解析为选项） */
function assertSafeRemoteUrl(url: string): string {
	const n = url.trim();
	if (!n || n.startsWith('-') || /[\n\r\0]/.test(n)) {
		throw new Error('Invalid remote url');
	}
	return n;
}

/** 解析 for-each-ref 标签输出：忽略空行与缺失字段，字段以 \x1f 分隔 */
function parseTags(stdout: string): TagEntry[] {
	const tags: TagEntry[] = [];
	for (const line of stdout.split(/\r?\n/)) {
		if (!line.trim()) {
			continue;
		}
		const [name = '', hash = '', date = '', subject = ''] = line.split('\x1f');
		if (!name) {
			continue;
		}
		tags.push({ name, hash, date, subject });
	}
	return tags;
}

/** 解析 `git remote -v` 输出：按名称合并 fetch/push 地址，忽略无法识别的行 */
function parseRemotes(stdout: string): RemoteEntry[] {
	const map = new Map<string, RemoteEntry>();
	for (const line of stdout.split(/\r?\n/)) {
		const m = /^(\S+)\t(.+?)\s+\((fetch|push)\)\s*$/.exec(line.trim());
		if (!m) {
			continue;
		}
		const name = m[1] ?? '';
		const url = m[2] ?? '';
		const kind = m[3];
		const entry = map.get(name) ?? { name, fetchUrl: '', pushUrl: '' };
		if (kind === 'fetch') {
			entry.fetchUrl = url;
		} else {
			entry.pushUrl = url;
		}
		map.set(name, entry);
	}
	return [...map.values()];
}

/** 标签列表：for-each-ref 按创建时间读取名称/hash/时间/主题 */
export async function listTags(ctx: GitActionContext, _args: GitActionArgs): Promise<IdeGitRpcResp> {
	const read = await readGitAction(ctx, [
		'for-each-ref',
		'--format=%(refname:short)%1f%(objectname)%1f%(creatordate:iso-strict)%1f%(subject)',
		'refs/tags',
	]);
	if (!read.ok) {
		return read.resp;
	}
	return { ok: true, tags: parseTags(read.result.stdout) };
}

/** 新建标签：有 message 走附注标签 `tag -a -m`，否则轻量标签 */
export async function createTag(ctx: GitActionContext, args: GitActionArgs): Promise<IdeGitRpcResp> {
	const opts = optionsAt(args);
	const name = assertSafeBranchSegment(asString(opts.name));
	const message = asString(opts.message);
	const refRaw = asString(opts.ref).trim();
	const ref = refRaw ? assertSafeRef(refRaw) : '';
	const target = ref ? [ref] : [];
	if (message) {
		return runGitAction(ctx, ['tag', '-a', name, '-m', message, ...target]);
	}
	return runGitAction(ctx, ['tag', name, ...target]);
}

/** 删除本地标签 */
export async function deleteTag(ctx: GitActionContext, args: GitActionArgs): Promise<IdeGitRpcResp> {
	const name = assertSafeBranchSegment(asString(optionsAt(args).name));
	return runGitAction(ctx, ['tag', '-d', name]);
}

/** 推送全部标签到远端（可指定 remote） */
export async function pushTags(ctx: GitActionContext, args: GitActionArgs): Promise<IdeGitRpcResp> {
	const remoteRaw = asString(optionsAt(args).remote).trim();
	const remote = remoteRaw ? assertSafeRemoteName(remoteRaw) : '';
	return runGitAction(ctx, ['push', ...(remote ? [remote] : []), '--tags'], true);
}

/** 删除远端标签：push --delete refs/tags/<name> */
export async function deleteRemoteTag(ctx: GitActionContext, args: GitActionArgs): Promise<IdeGitRpcResp> {
	const opts = optionsAt(args);
	const remote = assertSafeRemoteName(asString(opts.remote));
	const name = assertSafeBranchSegment(asString(opts.name));
	return runGitAction(ctx, ['push', remote, '--delete', `refs/tags/${name}`], true);
}

/** 远端列表：remote -v 解析并去重 */
export async function listRemotes(ctx: GitActionContext, _args: GitActionArgs): Promise<IdeGitRpcResp> {
	const read = await readGitAction(ctx, ['remote', '-v']);
	if (!read.ok) {
		return read.resp;
	}
	return { ok: true, remotes: parseRemotes(read.result.stdout) };
}

/** 新增远端 */
export async function addRemote(ctx: GitActionContext, args: GitActionArgs): Promise<IdeGitRpcResp> {
	const opts = optionsAt(args);
	const name = assertSafeRemoteName(asString(opts.name));
	const url = assertSafeRemoteUrl(asString(opts.url));
	return runGitAction(ctx, ['remote', 'add', name, url]);
}

/** 删除远端 */
export async function removeRemote(ctx: GitActionContext, args: GitActionArgs): Promise<IdeGitRpcResp> {
	const name = assertSafeRemoteName(asString(optionsAt(args).name));
	return runGitAction(ctx, ['remote', 'remove', name]);
}

/** 修改远端地址 */
export async function setRemoteUrl(ctx: GitActionContext, args: GitActionArgs): Promise<IdeGitRpcResp> {
	const opts = optionsAt(args);
	const name = assertSafeRemoteName(asString(opts.name));
	const url = assertSafeRemoteUrl(asString(opts.url));
	return runGitAction(ctx, ['remote', 'set-url', name, url]);
}

/** 抓取远端：缺省 --all，可追加 --prune/--tags，silent 关闭命令事件广播 */
export async function fetchRemote(ctx: GitActionContext, args: GitActionArgs): Promise<IdeGitRpcResp> {
	const opts = optionsAt(args);
	const remoteRaw = asString(opts.remote).trim();
	const remote = remoteRaw ? assertSafeRemoteName(remoteRaw) : '';
	const gitArgs = [
		'fetch',
		remote || '--all',
		...(asBool(opts.prune) ? ['--prune'] : []),
		...(asBool(opts.tags) ? ['--tags'] : []),
	];
	const r = await runGit(ctx.cwd, gitArgs, {
		network: true,
		rootKey: ctx.rootKey,
		silent: asBool(opts.silent),
	});
	return r.ok ? { ok: true } : gitFailureResp(r);
}

/** 清理远端失效引用：缺省 --all */
export async function pruneRemotes(ctx: GitActionContext, args: GitActionArgs): Promise<IdeGitRpcResp> {
	const remoteRaw = asString(optionsAt(args).remote).trim();
	const remote = remoteRaw ? assertSafeRemoteName(remoteRaw) : '';
	return runGitAction(ctx, ['remote', 'prune', remote || '--all'], true);
}

/** 标签与远端管理 action 注册表 */
export const gitOpsTagsRemotesHandlers: Record<string, GitExtendedActionHandler> = {
	'git:listTags': listTags,
	'git:createTag': createTag,
	'git:deleteTag': deleteTag,
	'git:pushTags': pushTags,
	'git:deleteRemoteTag': deleteRemoteTag,
	'git:listRemotes': listRemotes,
	'git:addRemote': addRemote,
	'git:removeRemote': removeRemote,
	'git:setRemoteUrl': setRemoteUrl,
	'git:fetchRemote': fetchRemote,
	'git:pruneRemotes': pruneRemotes,
};
