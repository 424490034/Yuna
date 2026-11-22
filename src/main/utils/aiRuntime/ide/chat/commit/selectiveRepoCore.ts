/**
 * 选择性提交的 git 基础访问：仓库探测、脏路径、HEAD 模式与内容、工作区状态。
 *
 * 所有命令以数组参数执行，不经过 shell；调用方可注入 GIT_INDEX_FILE 等环境变量。
 */

import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { buildGitEnv } from '../../../../nodeServer/server/ideAsync/gitRunCore';

/** git 命令结果 */
export interface GitResult {
	ok: boolean;
	stdout: string;
	stderr: string;
	exitCode: number | null;
}

/** git 原始字节结果 */
export interface GitBufferResult {
	ok: boolean;
	stdout: Buffer;
	stderr: string;
	exitCode: number | null;
}

/** 仓库身份 */
export interface RepoIdentity {
	/** 仓库顶层目录 */
	topLevel: string;
	/** 绝对 git 目录 */
	gitDir: string;
	/** 当前 HEAD；首次提交前为 null */
	head: string | null;
	/** 当前分支名（detached 时为空） */
	branch: string;
}

/** 脏路径条目 */
export interface DirtyPath {
	/** 仓库相对路径 */
	path: string;
	/** 暂存区相对 HEAD 有改动 */
	staged: boolean;
	/** 工作区相对暂存区有改动 */
	unstaged: boolean;
	/** 未跟踪 */
	untracked: boolean;
	/** 嵌套仓库/子模块 */
	submodule: boolean;
}

/** 执行 git 文本命令 */
export function runGitText(cwd: string, args: readonly string[], extraEnv?: NodeJS.ProcessEnv): Promise<GitResult> {
	return new Promise((resolve) => {
		execFile(
			'git',
			[...args],
			{
				cwd,
				env: { ...buildGitEnv(), ...extraEnv },
				encoding: 'utf8',
				maxBuffer: 32 * 1024 * 1024,
				windowsHide: true,
			},
			(error, stdout, stderr) => {
				const code =
					error && typeof (error as { code?: unknown }).code === 'number'
						? ((error as { code?: number }).code ?? null)
						: error
							? null
							: 0;
				resolve({
					ok: !error,
					stdout: String(stdout ?? ''),
					stderr: String(stderr ?? ''),
					exitCode: code,
				});
			},
		);
	});
}

/** 执行 git 命令并返回原始字节（用于二进制 blob） */
export function runGitBuffer(
	cwd: string,
	args: readonly string[],
	extraEnv?: NodeJS.ProcessEnv,
): Promise<GitBufferResult> {
	return new Promise((resolve) => {
		execFile(
			'git',
			[...args],
			{
				cwd,
				env: { ...buildGitEnv(), ...extraEnv },
				encoding: 'buffer',
				maxBuffer: 64 * 1024 * 1024,
				windowsHide: true,
			},
			(error, stdout, stderr) => {
				const code =
					error && typeof (error as { code?: unknown }).code === 'number'
						? ((error as { code?: number }).code ?? null)
						: error
							? null
							: 0;
				resolve({
					ok: !error,
					stdout: Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout ?? ''),
					stderr: String(stderr ?? ''),
					exitCode: code,
				});
			},
		);
	});
}

/** 探测仓库身份；非仓库返回 null */
export async function readRepoIdentity(cwd: string): Promise<RepoIdentity | null> {
	const top = await runGitText(cwd, ['rev-parse', '--show-toplevel']);
	if (!top.ok) {
		return null;
	}
	const topLevel = top.stdout.trim();
	const gitDirResult = await runGitText(topLevel, ['rev-parse', '--absolute-git-dir']);
	if (!gitDirResult.ok) {
		return null;
	}
	const head = await runGitText(topLevel, ['rev-parse', '--verify', 'HEAD']);
	const branch = await runGitText(topLevel, ['rev-parse', '--abbrev-ref', 'HEAD']);
	return {
		topLevel,
		gitDir: gitDirResult.stdout.trim(),
		head: head.ok ? head.stdout.trim() : null,
		branch: branch.ok ? branch.stdout.trim() : '',
	};
}

/** 读取仓库脏路径（NUL 分隔，未跟踪展开到文件） */
export async function listDirtyPaths(topLevel: string): Promise<DirtyPath[]> {
	const result = await runGitText(topLevel, ['status', '--porcelain=v1', '-z', '-uall']);
	if (!result.ok) {
		throw new Error(result.stderr || 'git status failed');
	}
	const segments = result.stdout.split('\0');
	const out: DirtyPath[] = [];
	for (let index = 0; index < segments.length; index++) {
		const record = segments[index];
		if (record.length < 4) {
			continue;
		}
		const xy = record.slice(0, 2);
		const raw = record.slice(3);
		if (xy[0] === 'R' || xy[1] === 'R' || xy[0] === 'C') {
			index += 1;
		}
		const submodule = raw.endsWith('/');
		const rel = submodule ? raw.slice(0, -1) : raw;
		const untracked = xy === '??';
		const conflict = ['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU'].includes(xy);
		out.push({
			path: rel,
			staged: xy[0] !== ' ' && !untracked && !conflict,
			unstaged: xy[1] !== ' ' || untracked,
			untracked,
			submodule,
		});
	}
	return out;
}

/** 读取 HEAD 中多个路径的 mode（缺省不存在） */
export async function readHeadModes(
	topLevel: string,
	head: string,
	paths: readonly string[],
): Promise<Map<string, string>> {
	const modes = new Map<string, string>();
	if (paths.length === 0) {
		return modes;
	}
	const result = await runGitText(topLevel, ['ls-tree', '-z', head, '--', ...paths]);
	if (!result.ok) {
		return modes;
	}
	for (const record of result.stdout.split('\0')) {
		if (!record) {
			continue;
		}
		const tab = record.indexOf('\t');
		if (tab < 0) {
			continue;
		}
		const mode = record.slice(0, record.indexOf(' '));
		const rel = record.slice(tab + 1);
		modes.set(rel, mode);
	}
	return modes;
}

/** 读取 HEAD 中某路径的原始内容；不存在返回 null */
export async function readHeadBytes(topLevel: string, head: string, rel: string): Promise<Buffer | null> {
	const result = await runGitBuffer(topLevel, ['cat-file', 'blob', `${head}:${rel}`]);
	return result.ok ? result.stdout : null;
}

/** 工作区文件状态：内容字节、git mode、是否符号链接 */
export interface WorktreeState {
	bytes: Buffer | null;
	/** 文件不存在时为 null */
	mode: string | null;
	/** 符号链接目标的文本内容 */
	linkText?: string;
	mtimeMs?: number;
}

/** 读取工作区路径状态（不跟随符号链接） */
export async function readWorktreeState(abs: string): Promise<WorktreeState> {
	try {
		const stat = await fs.lstat(abs);
		if (stat.isSymbolicLink()) {
			return { bytes: null, mode: '120000', linkText: await fs.readlink(abs), mtimeMs: stat.mtimeMs };
		}
		if (!stat.isFile()) {
			return { bytes: null, mode: null };
		}
		const bytes = await fs.readFile(abs);
		return {
			bytes,
			mode: stat.mode & 0o111 ? '100755' : '100644',
			mtimeMs: stat.mtimeMs,
		};
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
			return { bytes: null, mode: null };
		}
		throw error;
	}
}

/** 提交时间与记录时间的容差 */
const COMMIT_TIME_SLACK_MS = 90_000;

/**
 * 首次记录后是否有提交改过该文件。
 * 以提交时间筛选，比较当前 HEAD 与最早相关提交的父提交中的 blob；
 * 任一读取失败按未前移处理，归属退回普通重放。
 */
export async function headMovedSince(
	topLevel: string,
	head: string,
	rel: string,
	since: number,
): Promise<boolean> {
	const result = await runGitText(topLevel, ['log', '--format=%ct %H %P', '--', rel]);
	if (!result.ok) {
		return false;
	}
	const commits = result.stdout
		.split('\n')
		.filter(Boolean)
		.map((line) => {
			const [time, sha, ...parents] = line.trim().split(' ');
			return { time: Number(time) * 1000, sha, parent: parents[0] };
		});
	const after = commits.filter((commit) => commit.time + COMMIT_TIME_SLACK_MS > since);
	if (after.length === 0) {
		return false;
	}
	const oldest = after[after.length - 1];
	const [now, then] = await Promise.all([
		runGitText(topLevel, ['rev-parse', '--verify', `${head}:${rel}`]),
		oldest.parent
			? runGitText(topLevel, ['rev-parse', '--verify', `${oldest.parent}:${rel}`])
			: Promise.resolve(undefined),
	]);
	const nowSha = now.ok ? now.stdout.trim() : null;
	const thenSha = then?.ok ? then.stdout.trim() : null;
	return nowSha !== thenSha;
}

/** 仓库相对路径转绝对路径（拒绝越界） */
export function resolveRepoPath(topLevel: string, rel: string): string | null {
	const abs = path.resolve(topLevel, rel);
	const root = path.resolve(topLevel);
	if (abs !== root && !abs.startsWith(root + path.sep)) {
		return null;
	}
	return abs;
}
