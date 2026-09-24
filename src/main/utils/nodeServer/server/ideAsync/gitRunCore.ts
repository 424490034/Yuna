/**
 * gitRunCore — git 命令执行基础设施（execFile 封装 + MinGit PATH 兜底 + 超时）。
 * 从 gitRpc.ts 抽出：写/读 action 模块与 RPC 壳共用，避免循环依赖。
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { getMinGitCmdDirIfExists } from '../../../binary/binaryEnv';

/** execFile 包装为 Promise */
export const execFileAsync = promisify(execFile);

/** 常规 git 命令超时（ms） */
export const GIT_TIMEOUT_MS = 30_000;
/** push/pull/fetch 等网络命令超时（ms） */
export const GIT_NETWORK_TIMEOUT_MS = 120_000;

/**
 * 构造 git 命令运行环境：在系统 PATH 尾部追加 MinGit cmd 目录（仅 Windows 且已解包）。
 * 与 CLI launcher 同语义：系统/mise/PATH 已有 git 优先，MinGit 仅兜底，
 * 让 IDE 源代码管理在无系统 git 的机器上仍可用。
 */
export function buildGitEnv(): NodeJS.ProcessEnv {
	const env: NodeJS.ProcessEnv = { ...process.env };
	// 关闭可选索引锁：status 等只读命令不再尝试获取索引锁，避免与其他 git 进程竞争锁导致阻塞
	env.GIT_OPTIONAL_LOCKS = '0';
	const minGitCmdDir = getMinGitCmdDirIfExists();
	if (minGitCmdDir) {
		const delimiter = path.delimiter;
		env.PATH = [...(env.PATH ?? '').split(delimiter), minGitCmdDir].filter(Boolean).join(delimiter);
	}
	return env;
}

/** 在指定 cwd 执行 git 命令（无仓库/执行失败均返回结构化错误） */
export async function runGit(
	cwd: string,
	args: string[],
	network = false,
): Promise<{ ok: true; stdout: string } | { ok: false; stderr: string }> {
	try {
		// 关闭 core.quotepath：中文等非 ASCII 路径按 UTF-8 原文输出，避免八进制转义破坏显示与路径匹配
		const { stdout } = await execFileAsync(
			'git',
			['-c', 'core.quotepath=false', ...args],
			{
				cwd,
				timeout: network ? GIT_NETWORK_TIMEOUT_MS : GIT_TIMEOUT_MS,
				maxBuffer: 16 * 1024 * 1024,
				windowsHide: true,
				env: buildGitEnv(),
			},
		);
		return { ok: true, stdout };
	} catch (err) {
		const e = err as { stderr?: string; message?: string; code?: string };
		const stderr = (e.stderr ?? e.message ?? 'git command failed').toString();
		return { ok: false, stderr };
	}
}

/** 从 stderr 提取用户可读错误（取首个有意义行） */
export function readableError(stderr: string): string {
	const line = stderr
		.split(/\r?\n/)
		.map((l) => l.trim())
		.find((l) => l.length > 0 && !l.startsWith('hint:'));
	return line ?? 'git command failed';
}
