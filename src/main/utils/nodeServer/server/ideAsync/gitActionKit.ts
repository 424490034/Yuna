/**
 * gitActionKit — SCM git action 共享基础设施。
 *
 * 统一 action 上下文、入参解构、路径安全校验、失败响应与命令执行包装，
 * 供 gitRpcWriteActions 与按域拆分的 gitOps* 模块复用，避免各模块重复实现校验逻辑。
 */

import type { IdeGitRpcResp } from './gitRpc';
import { runGit, readableError, type GitRunResult } from './gitRunCore';

/** action 执行上下文（gitRpc 主 switch 解析并探测后传入） */
export interface GitActionContext {
	/** 工作区根（可能是仓库子目录） */
	cwd: string;
	/** 仓库顶层目录 */
	topLevel: string;
	/** 仓库根标识：缺省不写 Git 日志、不广播命令事件 */
	rootKey?: string;
}

/** action 入参元组 */
export type GitActionArgs = unknown[];

/** 读取动作入参（args 元组按位解构） */
export function argAt(args: GitActionArgs, index: number): unknown {
	return Array.isArray(args) ? args[index] : undefined;
}

/** 将未知值收窄为字符串（非法回退空串） */
export function asString(value: unknown): string {
	return typeof value === 'string' ? value : '';
}

/** 将未知值收窄为布尔（仅严格 true 为真） */
export function asBool(value: unknown): boolean {
	return value === true;
}

/** 将未知值收窄为有限数字（非法回退缺省值） */
export function asNumber(value: unknown, fallback: number): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** 将未知值收窄为普通对象（非法回退空对象） */
export function asRecord(value: unknown): Record<string, unknown> {
	return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** 工作区相对路径安全校验：非空、无路径分隔穿越、不以 `-` 开头（防 git 选项注入） */
export function assertSafeRel(rel: string): string {
	const n = rel.trim().replace(/\\/g, '/');
	if (!n || n.startsWith('-') || n.includes('..')) {
		throw new Error('Invalid path');
	}
	return n;
}

/** 从 stderr 识别合并冲突并解析冲突文件列表（"CONFLICT ...: <reason> in <path>"） */
export function conflictPaths(stderr: string): string[] {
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
export async function runGitAction(
	ctx: GitActionContext,
	gitArgs: string[],
	network = false,
): Promise<IdeGitRpcResp> {
	const r = await runGit(ctx.cwd, gitArgs, { network, rootKey: ctx.rootKey });
	return r.ok ? { ok: true } : gitFailureResp(r);
}

/** 执行只读 git 命令，失败时返回统一错误响应（成功时返回原始结果供解析） */
export async function readGitAction(
	ctx: GitActionContext,
	gitArgs: string[],
): Promise<{ ok: true; result: GitRunResult } | { ok: false; resp: IdeGitRpcResp }> {
	const r = await runGit(ctx.cwd, gitArgs, { rootKey: ctx.rootKey });
	return r.ok ? { ok: true, result: r } : { ok: false, resp: gitFailureResp(r) };
}
