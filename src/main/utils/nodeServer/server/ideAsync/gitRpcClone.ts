/**
 * gitRpcClone — git clone 扩展 action。
 *
 * 面向尚无仓库的目标目录：校验 URL 与目标目录（不存在或为空目录）后执行
 * `git clone <url> <path>`，成功回报克隆路径。克隆目标在已有仓库之外，
 * 不要求上下文根已存在；rootKey 仅作日志归属透传。
 */

import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { readableError } from './gitRunCore';
import type { GitActionArgs, GitActionContext } from './gitActionKit';
import type { IdeGitRpcResp } from './gitRpc';

/** 合法克隆地址：http(s)/ssh/git/file 协议前缀 */
const REMOTE_URL_PROTOCOL = /^(https?|ssh|git|file):\/\//;
/** 合法克隆地址：scp 形态（user@host:path） */
const REMOTE_URL_SCP = /^[^\s@]+@[^\s@:/]+:[^\s@]+$/;

/** clone 入参形状 */
export interface GitCloneArgs {
	/** 仓库地址（http(s)/ssh/git/file 或 scp 形态） */
	url: unknown;
	/** 目标目录（绝对路径） */
	path: unknown;
	/** 仓库根标识（仅日志归属，不要求已存在根） */
	rootKey?: unknown;
}

/**
 * 解构并收窄入参：首参为 payload 对象（url/path），
 * 末位字符串参数为 rootKey（多根路由统一约定）。
 */
function parseCloneArgs(args: GitActionArgs): GitCloneArgs {
	const payload = Array.isArray(args) && typeof args[0] === 'object' && args[0] !== null
		? (args[0] as Record<string, unknown>)
		: {};
	const last = args.length > 0 ? args[args.length - 1] : undefined;
	const rootKey = typeof last === 'string' ? last : payload.rootKey;
	return { url: payload.url, path: payload.path, rootKey };
}

/** 校验仓库地址：非空、无空白、无路径穿越，且为协议前缀或 scp 形态 */
function assertValidUrl(url: unknown): string {
	const value = typeof url === 'string' ? url.trim() : '';
	if (!value || /\s/.test(value) || value.includes('..')) {
		throw new Error('invalid-url');
	}
	if (REMOTE_URL_PROTOCOL.test(value)) {
		return value;
	}
	// info scp 形态不带协议前缀，剔除可能携带的 scheme 后再判定
	const bare = value.includes('://') ? value.slice(value.indexOf('://') + 3) : value;
	if (!REMOTE_URL_SCP.test(bare)) {
		throw new Error('invalid-url');
	}
	return value;
}

/** 校验目标目录：绝对路径、不存在或为空目录 */
async function assertValidTargetDir(rawPath: unknown): Promise<string> {
	const value = typeof rawPath === 'string' ? rawPath.trim() : '';
	if (!value || !path.isAbsolute(value) || value.includes('..')) {
		throw new Error('invalid-path');
	}
	const target = path.resolve(value);
	try {
		// info 目录已存在时要求为空目录（git clone 本身也要求空目标）
		const stat = await fs.stat(target);
		if (!stat.isDirectory()) {
			throw new Error('invalid-path');
		}
		const entries = await fs.readdir(target);
		if (entries.length > 0) {
			throw new Error('target-exists');
		}
	} catch (error) {
		// info 目录不存在（ENOENT）是合法目标；其余非校验异常按 invalid-path 处理
		const message = error instanceof Error ? error.message : '';
		if (message === 'target-exists' || message === 'invalid-path') {
			throw error;
		}
		if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') {
			throw new Error('invalid-path');
		}
	}
	return target;
}

/** 生成 git clone 子进程（回调签名与 node execFile 一致，便于单测注入） */
function execFileAsync(
	file: string,
	args: readonly string[],
	options: Record<string, unknown>,
	callback: (error: Error | null, stdout?: string, stderr?: string) => void,
): void {
	execFile(file, args, options, callback);
}

/** 校验异常 → 失败响应（保留校验错误码，未知异常回落 invalid-url） */
function invalidResp(error: unknown): IdeGitRpcResp {
	const message = error instanceof Error ? error.message : '';
	const known = ['invalid-url', 'invalid-path', 'target-exists'];
	return { ok: false, error: known.includes(message) ? message : 'invalid-url' };
}

/**
 * git:clone handler：校验地址与目标目录后执行 git clone，
 * 成功返回 `{ ok: true, path }`；失败返回 clone-failed 与 stderr 首行。
 */
export async function clone(ctx: GitActionContext, args: GitActionArgs): Promise<IdeGitRpcResp> {
	let payload: GitCloneArgs;
	try {
		payload = parseCloneArgs(args);
		const url = assertValidUrl(payload.url);
		const target = await assertValidTargetDir(payload.path);
		// info rootKey 仅作日志归属透传（克隆目标在已有仓库之外，不要求上下文根已存在）
		const rootKey =
			typeof payload.rootKey === 'string' && payload.rootKey.trim() ? payload.rootKey.trim() : ctx.rootKey;
		const stderr = await new Promise<string>((resolve) => {
			execFileAsync(
				'git',
				['clone', url, target],
				{ cwd: ctx.cwd, windowsHide: true, env: process.env, rootKey },
				(error, _stdout, errText) => {
					resolve(error ? String(errText ?? error.message ?? '') : '');
				},
			);
		});
		if (stderr) {
			return { ok: false, error: 'clone-failed', message: readableError(stderr) };
		}
		return { ok: true, path: target };
	} catch (error) {
		return invalidResp(error);
	}
}
