/**
 * gitOpsDiffStash — SCM diff / stash / 未跟踪文件丢弃 action。
 *
 * 覆盖暂存区、工作区与引用间 diff，stash 变体与索引文件读取；
 * 通过 gitOpsRegistry 注册，主入口探测上下文后按 action 分发。
 */

import path from 'node:path';
import fs from 'node:fs/promises';
import { wsRelToRepoRel } from './gitCore';
import { runGit } from './gitRunCore';
import { assertSafeRef } from './gitRpcReadActions';
import type { IdeGitRpcResp } from './gitRpc';
import type { GitExtendedActionHandler } from './gitOpsRegistry';
import {
	argAt,
	asNumber,
	asRecord,
	asString,
	assertSafeRel,
	gitFailureResp,
	runGitAction,
	type GitActionArgs,
	type GitActionContext,
} from './gitActionKit';

/** diff 文本上限（超出截断） */
const MAX_DIFF_CHARS = 200_000;

/** diff 文本解析结果 */
interface DiffOutcome {
	/** 截断后的 diff 文本 */
	diff: string;
	/** 是否二进制变更 */
	isBinary: boolean;
	/** 是否发生截断 */
	truncated: boolean;
}

/** diff 命令执行结果：成功携带解析结果，失败携带统一响应 */
type DiffCommandResult = ({ ok: true } & DiffOutcome) | { ok: false; resp: IdeGitRpcResp };

/** 构造 diff 输出：超限截断并做二进制判定 */
function toDiffOutcome(stdout: string): DiffOutcome {
	const isBinary = stdout.includes('Binary files') || stdout.includes('\0');
	const truncated = stdout.length > MAX_DIFF_CHARS;
	const diff = truncated ? `${stdout.slice(0, MAX_DIFF_CHARS)}\n... (truncated)` : stdout;
	return { diff, isBinary, truncated };
}

/** 执行 diff 类命令并统一截断/二进制处理 */
async function runDiffCommand(
	ctx: GitActionContext,
	gitArgs: string[],
): Promise<DiffCommandResult> {
	const result = await runGit(ctx.cwd, gitArgs, { rootKey: ctx.rootKey });
	if (!result.ok) {
		return { ok: false, resp: gitFailureResp(result) };
	}
	return { ok: true, ...toDiffOutcome(result.stdout) };
}

/** 读取动作选项对象（约定位于 args[0]） */
function optionsOf(args: GitActionArgs): Record<string, unknown> {
	return asRecord(argAt(args, 0));
}

/** 解析可选 rel：空值返回空串，非空校验后转仓库相对路径 */
function resolveOptionalRepoRel(
	opts: Record<string, unknown>,
	ctx: GitActionContext,
): string {
	const rel = asString(opts.rel).trim();
	return rel ? wsRelToRepoRel(assertSafeRel(rel), ctx.cwd, ctx.topLevel) : '';
}

/** 解析必填 rel 并转仓库相对路径 */
function resolveRepoRel(opts: Record<string, unknown>, ctx: GitActionContext): string {
	return wsRelToRepoRel(assertSafeRel(asString(opts.rel)), ctx.cwd, ctx.topLevel);
}

/** 读取 stash 序号（缺省 0，负数归零） */
function stashIndex(opts: Record<string, unknown>): number {
	const index = asNumber(opts.index, 0);
	return index >= 0 ? Math.floor(index) : 0;
}

/** 追加可选的 -m 消息参数 */
function appendMessage(
	gitArgs: string[],
	opts: Record<string, unknown>,
): string[] {
	const message = asString(opts.message).trim();
	return message ? [...gitArgs, '-m', message] : gitArgs;
}

/** 暂存区 diff（index 相对 HEAD） */
async function diffStaged(
	ctx: GitActionContext,
	args: GitActionArgs,
): Promise<IdeGitRpcResp> {
	const repoRel = resolveOptionalRepoRel(optionsOf(args), ctx);
	const gitArgs = ['diff', '--cached', '--no-ext-diff', '-U3'];
	if (repoRel) {
		gitArgs.push('--', repoRel);
	}
	const result = await runDiffCommand(ctx, gitArgs);
	return result.ok
		? { ok: true, diff: result.diff, isBinary: result.isBinary, truncated: result.truncated }
		: result.resp;
}

/** 工作区 diff（相对 index） */
async function diffWorktree(
	ctx: GitActionContext,
	args: GitActionArgs,
): Promise<IdeGitRpcResp> {
	const repoRel = resolveOptionalRepoRel(optionsOf(args), ctx);
	const gitArgs = ['diff', '--no-ext-diff', '-U3'];
	if (repoRel) {
		gitArgs.push('--', repoRel);
	}
	const result = await runDiffCommand(ctx, gitArgs);
	return result.ok
		? { ok: true, diff: result.diff, isBinary: result.isBinary, truncated: result.truncated }
		: result.resp;
}

/** 两个引用之间的 diff */
async function diffRefs(
	ctx: GitActionContext,
	args: GitActionArgs,
): Promise<IdeGitRpcResp> {
	const opts = optionsOf(args);
	const base = assertSafeRef(asString(opts.base));
	const target = assertSafeRef(asString(opts.target));
	const repoRel = resolveOptionalRepoRel(opts, ctx);
	const gitArgs = ['diff', base, target, '--no-ext-diff', '-U3'];
	if (repoRel) {
		gitArgs.push('--', repoRel);
	}
	const result = await runDiffCommand(ctx, gitArgs);
	return result.ok
		? { ok: true, diff: result.diff, isBinary: result.isBinary, truncated: result.truncated }
		: result.resp;
}

/** 读取索引中的文件内容（`:rel` 语法） */
async function showIndexFile(
	ctx: GitActionContext,
	args: GitActionArgs,
): Promise<IdeGitRpcResp> {
	const repoRel = resolveRepoRel(optionsOf(args), ctx);
	const result = await runGit(ctx.cwd, ['show', `:${repoRel}`], { rootKey: ctx.rootKey });
	if (!result.ok) {
		// info 索引中不存在该文件：返回语义错误供前端区分未暂存
		if (/exists on disk, but not in/i.test(result.stderr)) {
			return { ok: false, error: 'file-not-found' };
		}
		return gitFailureResp(result);
	}
	const isBinary = result.stdout.includes('\0');
	return { ok: true, content: result.stdout, isBinary };
}

/** 应用指定 stash（缺省最新） */
async function stashApply(
	ctx: GitActionContext,
	args: GitActionArgs,
): Promise<IdeGitRpcResp> {
	const index = stashIndex(optionsOf(args));
	return runGitAction(ctx, ['stash', 'apply', `stash@{${index}}`]);
}

/** 暂存并包含未跟踪文件 */
async function stashIncludeUntracked(
	ctx: GitActionContext,
	args: GitActionArgs,
): Promise<IdeGitRpcResp> {
	const gitArgs = appendMessage(['stash', 'push', '-u'], optionsOf(args));
	return runGitAction(ctx, gitArgs);
}

/** 仅暂存已暂存区改动 */
async function stashStaged(
	ctx: GitActionContext,
	args: GitActionArgs,
): Promise<IdeGitRpcResp> {
	const gitArgs = appendMessage(['stash', 'push', '--staged'], optionsOf(args));
	return runGitAction(ctx, gitArgs);
}

/** 清空全部 stash */
async function stashDropAll(ctx: GitActionContext): Promise<IdeGitRpcResp> {
	return runGitAction(ctx, ['stash', 'clear']);
}

/** 查看指定 stash 的补丁内容（缺省最新） */
async function stashShow(
	ctx: GitActionContext,
	args: GitActionArgs,
): Promise<IdeGitRpcResp> {
	const index = stashIndex(optionsOf(args));
	const result = await runDiffCommand(ctx, ['stash', 'show', '-p', `stash@{${index}}`]);
	return result.ok ? { ok: true, diff: result.diff } : result.resp;
}

/** 解析 porcelain -z 输出中的未跟踪路径（状态码 ??） */
function parseUntrackedPaths(stdout: string): Set<string> {
	const paths = new Set<string>();
	const entries = stdout.split('\0');
	for (let i = 0; i < entries.length; i += 1) {
		const entry = entries[i];
		if (!entry || entry.length < 4) {
			continue;
		}
		const xy = entry.slice(0, 2);
		// info 重命名/复制条目附带原路径，独占下一个 NUL 片段
		if (xy.startsWith('R') || xy.startsWith('C')) {
			i += 1;
		}
		if (xy === '??') {
			paths.add(entry.slice(3));
		}
	}
	return paths;
}

/** 提取错误文案 */
function errorText(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** 移入系统回收站；回收站不可用时回退永久删除 */
async function trashPath(abs: string): Promise<void> {
	// info 归一化为系统分隔符，避免正斜杠导致回收站 API 解析失败
	const target = path.resolve(abs);
	try {
		// info 延迟加载 electron：纯逻辑单测可注入 shell.trashItem
		const { shell } = await import('electron');
		await shell.trashItem(target);
		return;
	} catch (trashError) {
		// info 回收站失败时仅在永久删除成功时才视为完成
		try {
			await fs.rm(target, { recursive: true, force: true });
		} catch {
			throw trashError;
		}
	}
}

/** 丢弃未跟踪文件到回收站（逐文件隔离失败） */
async function discardUntracked(
	ctx: GitActionContext,
	args: GitActionArgs,
): Promise<IdeGitRpcResp> {
	const opts = optionsOf(args);
	const rawRels = Array.isArray(opts.rels) ? opts.rels : [];
	const rels = rawRels.map((value) => asString(value)).filter((rel) => rel.length > 0);
	if (rels.length === 0) {
		return { ok: true, trashed: [], failed: [] };
	}
	// info status 在仓库顶层执行，输出路径即仓库相对路径
	const status = await runGit(ctx.topLevel, ['status', '--porcelain', '-z', '-uall'], {
		rootKey: ctx.rootKey,
	});
	if (!status.ok) {
		return gitFailureResp(status);
	}
	const untracked = parseUntrackedPaths(status.stdout);
	const trashed: string[] = [];
	const failed: { rel: string; error: string }[] = [];
	for (const rel of rels) {
		// info 逐文件隔离：单个失败不影响其余文件
		try {
			const repoRel = wsRelToRepoRel(assertSafeRel(rel), ctx.cwd, ctx.topLevel);
			if (!untracked.has(repoRel)) {
				throw new Error('not-untracked');
			}
			const abs = path.resolve(ctx.topLevel, repoRel);
			const inside = path.relative(ctx.topLevel, abs);
			if (!inside || inside.startsWith('..') || path.isAbsolute(inside)) {
				throw new Error('invalid path');
			}
			await trashPath(abs);
			trashed.push(rel);
		} catch (error) {
			failed.push({ rel, error: errorText(error) });
		}
	}
	return { ok: true, trashed, failed };
}

/** 按域注册的扩展 action 处理器 */
export const gitOpsDiffStashHandlers: Record<string, GitExtendedActionHandler> = {
	'git:diffStaged': diffStaged,
	'git:diffWorktree': diffWorktree,
	'git:diffRefs': diffRefs,
	'git:showIndexFile': showIndexFile,
	'git:stashApply': stashApply,
	'git:stashIncludeUntracked': stashIncludeUntracked,
	'git:stashStaged': stashStaged,
	'git:stashDropAll': stashDropAll,
	'git:stashShow': stashShow,
	'git:discardUntracked': discardUntracked,
};
