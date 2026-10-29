/**
 * gitRpcWriteActions — SCM 写操作 action 实现（stageFile/unstage/clean/pull/fetch/
 * undoCommit/分支管理/stash 系/cherry-pick/revert/行级暂存）。
 *
 * 由 gitRpc.ts 主 switch 在解析并探测 git 上下文后薄委托调用；git 命令均为数组式
 * spawn（不经 shell），ref/分支/路径入参经 gitCore 白名单校验，rootKey 多根路由由调用方完成。
 */

import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import { assertSafeBranchSegment, wsRelToRepoRel } from './gitCore';
import { applySelectedChanges, serializeLines, type LineChangeLike } from './stagingCore';
import { runGit, readableError, type GitRunResult } from './gitRunCore';
import type { IdeGitRpcResp } from './gitRpc';

/** action 执行上下文（gitRpc 主 switch 解析并探测后传入） */
export interface GitActionContext {
	/** 工作区根（可能是仓库子目录） */
	cwd: string;
	/** 仓库顶层目录 */
	topLevel: string;
	/** 仓库根标识：缺省不写 Git 日志、不广播命令事件 */
	rootKey?: string;
}

type Args = unknown[];

/** 读取动作入参（args 元组按位解构） */
function argAt(args: Args, index: number): unknown {
	return Array.isArray(args) ? args[index] : undefined;
}

/** 将未知值收窄为字符串（非法回退空串） */
function asString(value: unknown): string {
	return typeof value === 'string' ? value : '';
}

/** 工作区相对路径安全校验：非空、无路径分隔穿越、不以 `-` 开头（防 git 选项注入） */
function assertSafeRel(rel: string): string {
	const n = rel.trim().replace(/\\/g, '/');
	if (!n || n.startsWith('-') || n.includes('..')) {
		throw new Error('Invalid path');
	}
	return n;
}

/** 从 stderr 识别合并冲突并解析冲突文件列表（"CONFLICT ...: <reason> in <path>"） */
function conflictPaths(stderr: string): string[] {
	const conflicts: string[] = [];
	for (const line of stderr.split(/\r?\n/)) {
		const m = /CONFLICT.*(?:in|for)\s+(.+?)\s*$/i.exec(line.trim());
		if (m?.[1]) {
			conflicts.push(m[1]);
		}
	}
	return conflicts;
}

/**
 * 由 GitRunResult 构造统一失败响应：
 * error 承载语义错误码（冲突固定为 conflict），message 为可读文案，
 * detail 保留首段 stderr 供旧调用方兜底，command/stdout/stderr/exitCode 供「查看命令输出」还原现场。
 */
export function gitFailureResp(result: GitRunResult, conflicts?: string[]): IdeGitRpcResp {
	const list = conflicts ?? conflictPaths(result.stderr);
	const isConflict = list.length > 0 || /CONFLICT/i.test(result.stderr);
	return {
		ok: false,
		error: isConflict ? 'conflict' : (result.errorCode ?? 'git command failed'),
		message: readableError(result.stderr),
		detail: result.stderr.slice(0, 500),
		command: result.command,
		args: result.args,
		stdout: result.stdout,
		stderr: result.stderr,
		exitCode: result.exitCode,
		durationMs: result.durationMs,
		...(isConflict ? { conflicts: list } : {}),
	};
}

/** 统一执行 git 命令并包装失败（冲突语义单独识别） */
async function run(
	ctx: GitActionContext,
	gitArgs: string[],
	network = false,
): Promise<IdeGitRpcResp> {
	const r = await runGit(ctx.cwd, gitArgs, { network, rootKey: ctx.rootKey });
	if (r.ok) {
		return { ok: true };
	}
	return gitFailureResp(r);
}

/** 单文件暂存：`git add -- <rel>` */
export async function stageFile(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const rel = assertSafeRel(asString(argAt(args, 0)));
	const repoRel = wsRelToRepoRel(rel, ctx.cwd, ctx.topLevel);
	return run(ctx, ['add', '--', repoRel]);
}

/** 取消暂存：单文件 `git reset HEAD -- <rel>`；全部 `git reset HEAD` */
export async function unstage(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const rel = asString(argAt(args, 0)).trim();
	if (!rel) {
		return run(ctx, ['reset', 'HEAD']);
	}
	const safe = assertSafeRel(rel);
	return run(ctx, ['reset', 'HEAD', '--', wsRelToRepoRel(safe, ctx.cwd, ctx.topLevel)]);
}

/**
 * 丢弃工作区更改：tracked 文件 `git checkout -- <rel>` 恢复 index 版本；
 * untracked/未跟踪文件用 `git clean -fd -- <rel>` 删除。all=true 时对整个仓库组合执行。
 * dir 模式（args[2]==='dir'）作用于目录：checkout 恢复已跟踪 + clean 清理未跟踪
 * （目录下常混合两类变更，单 checkout 会残留未跟踪文件）。
 */
export async function clean(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const all = argAt(args, 1) === true;
	if (all) {
		const co = await run(ctx, ['checkout', '--', '.']);
		if (!co.ok) {
			return co;
		}
		return run(ctx, ['clean', '-fd']);
	}
	const rel = assertSafeRel(asString(argAt(args, 0)));
	const repoRel = wsRelToRepoRel(rel, ctx.cwd, ctx.topLevel);
	// info 目录模式：两步组合执行；checkout 未命中（纯未跟踪目录）属正常态，以 clean 结果为准
	if (argAt(args, 2) === 'dir') {
		const co = await run(ctx, ['checkout', '--', repoRel]);
		const coMissed = !co.ok && /did not match any file/i.test(String(co.detail ?? ''));
		const cl = await run(ctx, ['clean', '-fd', '--', repoRel]);
		if (!cl.ok) {
			return cl;
		}
		return co.ok || coMissed ? { ok: true } : co;
	}
	const co = await run(ctx, ['checkout', '--', repoRel]);
	// info checkout 对 untracked 文件报 pathspec 未命中：属正常态，改走 clean 删除
	if (!co.ok && /did not match any file/i.test(String(co.detail ?? ''))) {
		return run(ctx, ['clean', '-fd', '--', repoRel]);
	}
	return co;
}

/** 拉取（要求已建立上游分支；无上游显式报错由渲染层引导） */
export async function pull(ctx: GitActionContext): Promise<IdeGitRpcResp> {
	const up = await runGit(ctx.cwd, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'], {
		rootKey: ctx.rootKey,
	});
	if (!up.ok) {
		return { ok: false, error: 'no-upstream', message: readableError(up.stderr) };
	}
	return run(ctx, ['pull', '--no-rebase'], true);
}

/** 抓取全部远端并清理失效引用 */
export async function fetch(ctx: GitActionContext, silent = false): Promise<IdeGitRpcResp> {
	const r = await runGit(ctx.cwd, ['fetch', '--all', '--prune'], {
		network: true,
		rootKey: ctx.rootKey,
		silent,
	});
	return r.ok ? { ok: true } : gitFailureResp(r);
}

/** 撤销上次提交（soft reset：变更回到暂存区；空仓库/无提交时显式报错） */
export async function undoCommit(ctx: GitActionContext): Promise<IdeGitRpcResp> {
	const head = await runGit(ctx.cwd, ['rev-parse', '--verify', 'HEAD'], { rootKey: ctx.rootKey });
	if (!head.ok) {
		return { ok: false, error: 'no-commit', message: readableError(head.stderr) };
	}
	// info reset 前捕获被撤销提交的完整信息（成功后随响应回传，供提交输入框回填）
	const msg = await runGit(ctx.cwd, ['log', '-1', '--format=%B'], { rootKey: ctx.rootKey });
	const reset = await run(ctx, ['reset', '--soft', 'HEAD~1']);
	if (!reset.ok) {
		return reset;
	}
	// info 读取失败不阻断撤销（commitMessage 空串时前端跳过回填）
	return { ...reset, commitMessage: msg.ok ? msg.stdout.replace(/\s+$/, '') : '' };
}

/** 删除本地分支（force=true 用 -D，前端对未合并分支做二次确认后传入） */
export async function deleteBranch(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const name = assertSafeBranchSegment(asString(argAt(args, 0)));
	const force = argAt(args, 1) === true;
	return run(ctx, ['branch', force ? '-D' : '-d', name]);
}

/** 重命名本地分支 */
export async function renameBranch(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const oldName = assertSafeBranchSegment(asString(argAt(args, 0)));
	const newName = assertSafeBranchSegment(asString(argAt(args, 1)));
	return run(ctx, ['branch', '-m', oldName, newName]);
}

/** stash 列表（`git stash list --format`；index 为 drop/pop 所需的 stash@{n} 序号） */
export async function stashList(ctx: GitActionContext): Promise<IdeGitRpcResp> {
	const r = await runGit(ctx.cwd, ['stash', 'list', '--format=%gd%x1f%ci%x1f%s'], { rootKey: ctx.rootKey });
	if (!r.ok) {
		return gitFailureResp(r);
	}
	const items = r.stdout
		.split(/\r?\n/)
		.filter(Boolean)
		.map((line, index) => {
			const [ref, date, message] = line.split('\x1f');
			return {
				index,
				ref: ref ?? `stash@{${index}}`,
				date: date ?? '',
				message: message ?? '',
			};
		});
	return { ok: true, items };
}

/** 暂存当前更改入 stash（可选 message） */
export async function stash(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const message = asString(argAt(args, 0)).trim();
	return run(ctx, message ? ['stash', 'push', '-m', message] : ['stash']);
}

/** 弹出指定 stash（默认最新） */
export async function stashPop(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const index = typeof argAt(args, 0) === 'number' ? (argAt(args, 0) as number) : 0;
	return run(ctx, ['stash', 'pop', `stash@{${index}}`]);
}

/** 丢弃指定 stash（默认最新） */
export async function stashDrop(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const index = typeof argAt(args, 0) === 'number' ? (argAt(args, 0) as number) : 0;
	return run(ctx, ['stash', 'drop', `stash@{${index}}`]);
}

/** cherry-pick 指定提交（冲突返回 conflict 错误码与文件列表） */
export async function cherryPick(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const hash = assertSafeBranchSegment(asString(argAt(args, 0)));
	return run(ctx, ['cherry-pick', hash]);
}

/** revert 指定提交（自动生成 revert 提交；冲突返回 conflict 错误码） */
export async function revertCommit(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const hash = assertSafeBranchSegment(asString(argAt(args, 0)));
	return run(ctx, ['revert', '--no-edit', hash]);
}

/**
 * 行级暂存/撤销：前端（Monaco diff editor）传 original（HEAD/index 版本）与 modified
 * （工作区版本）内容、逐块行变更与选区；本函数把选区内改动应用到 original 得到新
 * index 内容，经 `git hash-object -w` 写入对象库后 `git update-index --cacheinfo` 更新暂存区。
 */
export async function stageRange(ctx: GitActionContext, args: Args): Promise<IdeGitRpcResp> {
	const payloadRaw = argAt(args, 0);
	const payload = (payloadRaw && typeof payloadRaw === 'object' ? payloadRaw : {}) as {
		rel?: unknown;
		originalContent?: unknown;
		modifiedContent?: unknown;
		changes?: unknown;
		selection?: unknown;
	};
	const rel = assertSafeRel(asString(payload.rel));
	const originalContent = asString(payload.originalContent);
	const modifiedContent = asString(payload.modifiedContent);
	const changesRaw = Array.isArray(payload.changes) ? payload.changes : [];
	const selectionRaw = (payload.selection && typeof payload.selection === 'object' ? payload.selection : {}) as {
		start?: unknown;
		end?: unknown;
	};
	const selection = {
		start: typeof selectionRaw.start === 'number' ? selectionRaw.start : 1,
		end: typeof selectionRaw.end === 'number' ? selectionRaw.end : 1,
	};
	const changes: LineChangeLike[] = changesRaw
		.filter((c): c is LineChangeLike => !!c && typeof c === 'object')
		.map((c) => ({
			originalStart: typeof c.originalStart === 'number' ? c.originalStart : 1,
			originalLength: typeof c.originalLength === 'number' ? c.originalLength : 0,
			modifiedStart: typeof c.modifiedStart === 'number' ? c.modifiedStart : 1,
			modifiedLength: typeof c.modifiedLength === 'number' ? c.modifiedLength : 0,
		}));
	const newLines = applySelectedChanges(
		originalContent.split('\n'),
		modifiedContent.split('\n'),
		changes,
		selection,
	);
	const blob = serializeLines(newLines, originalContent.endsWith('\n') || originalContent === '');
	// info 写临时文件经 hash-object 入对象库（execFile 无 stdin；临时文件用后即删）
	const tmpFile = path.join(os.tmpdir(), `yuna-stage-${Date.now()}-${Math.random().toString(36).slice(2)}`);
	try {
		await fs.writeFile(tmpFile, blob, 'utf-8');
		const hash = await runGit(ctx.cwd, ['hash-object', '-w', tmpFile], { rootKey: ctx.rootKey });
		if (!hash.ok) {
			return gitFailureResp(hash);
		}
		const repoRel = wsRelToRepoRel(rel, ctx.cwd, ctx.topLevel);
		const update = await runGit(
			ctx.cwd,
			['update-index', '--cacheinfo', `100644,${hash.stdout.trim()},${repoRel}`],
			{ rootKey: ctx.rootKey },
		);
		if (!update.ok) {
			return gitFailureResp(update);
		}
		return { ok: true };
	} finally {
		await fs.rm(tmpFile, { force: true });
	}
}
