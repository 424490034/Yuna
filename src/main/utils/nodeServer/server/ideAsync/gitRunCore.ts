/**
 * gitRunCore — git 命令执行基础设施（execFile 封装 + MinGit PATH 兜底 + 超时）。
 * 从 gitRpc.ts 抽出：写/读 action 模块与 RPC 壳共用，避免循环依赖。
 */

import { execFile, type ChildProcess, type ExecFileOptions } from 'node:child_process';
import path from 'node:path';
import { getMinGitCmdDirIfExists } from '../../../binary/binaryEnv';
import { classifyGitErrorCode, formatGitCommand, type GitErrorCode } from './gitCore';
import { appendGitLogEntry, type GitLogEntry } from './gitLogBuffer';
import { invalidateGitProbeCache } from './gitProbeCache';
import { isMutatingGitCommand } from './gitMutatingCommands';

/** 进行中的 git 进程（rootKey → child）：供 abortGitRun 中止（用户主动取消提交等） */
const runningByRoot = new Map<string, ChildProcess>();

/** 中止指定 rootKey 上正在运行的 git 命令（返回是否确有可中止进程） */
export function abortGitRun(rootKey: string): boolean {
	const child = runningByRoot.get(rootKey);
	if (!child) {
		return false;
	}
	try {
		// 进程可能已退出：kill 失败不影响返回
		child.kill();
	} catch {
		// 忽略 kill 异常
	}
	runningByRoot.delete(rootKey);
	return true;
}

/**
 * execFile 包装为 Promise；显式传入 abortKey 的非静默命令登记进程句柄以支持中止。
 * 保持与 promisify(execFile) 相同的调用签名，便于既有单测 mock。
 * @param abortKey 中止登记键（可选；并发调用各自持有独立键，不再共享模块级待登记槽位）
 */
export function execFileAsync(
	file: string,
	args: readonly string[],
	options: ExecFileOptions,
	abortKey?: string,
): Promise<{ stdout: string; stderr: string }> {
	return new Promise((resolve, reject) => {
		const child = execFile(file, args, options, (error, stdout, stderr) => {
			if (error) {
				reject(error);
				return;
			}
			resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
		});
		// info 按调用方显式键登记句柄：execFile 构造即同步启动，键直接作为入参传入
		if (abortKey) {
			runningByRoot.set(abortKey, child);
			child.once('close', () => {
				if (runningByRoot.get(abortKey) === child) {
					runningByRoot.delete(abortKey);
				}
			});
		}
	});
}

/**
 * 构造 git 命令运行环境：在系统 PATH 尾部追加 MinGit cmd 目录（仅 Windows 且已解包）。
 * 与 CLI launcher 同语义：系统/mise/PATH 已有 git 优先，MinGit 仅兜底，
 * 让 IDE 源代码管理在无系统 git 的机器上仍可用。
 */
export function buildGitEnv(): NodeJS.ProcessEnv {
	const env: NodeJS.ProcessEnv = { ...process.env };
	// 关闭可选索引锁：status 等只读命令不再尝试获取索引锁，避免与其他 git 进程竞争锁导致阻塞
	env.GIT_OPTIONAL_LOCKS = '0';
	// info 禁用交互式凭据提示：命令不再设固定超时，git 不得因等待用户名/密码输入而挂起
	env.GIT_TERMINAL_PROMPT = '0';
	// info 禁用分页器与编辑器：非交互进程不得被 pager/编辑器阻塞（修补提交沿用原信息等场景）
	env.GIT_PAGER = 'cat';
	env.GIT_EDITOR = 'true';
	const minGitCmdDir = getMinGitCmdDirIfExists();
	if (minGitCmdDir) {
		const delimiter = path.delimiter;
		env.PATH = [...(env.PATH ?? '').split(delimiter), minGitCmdDir].filter(Boolean).join(delimiter);
	}
	return env;
}

/** 单条 git 命令的结构化执行结果（成功与失败共享形状，便于统一采集日志与错误信息） */
export interface GitRunResult {
	/** 是否执行成功（退出码为 0） */
	ok: boolean;
	/** 标准输出原文 */
	stdout: string;
	/** 标准错误原文（成功时可能仍非空，如 git 的提示行） */
	stderr: string;
	/** 进程退出码；被信号终止或 spawn 失败时为 null */
	exitCode: number | null;
	/** 完整命令回显（形如 `git add -- src/a.ts`） */
	command: string;
	/** 实际传给 git 的参数数组 */
	args: string[];
	/** 执行耗时（ms） */
	durationMs: number;
	/** stderr 归类出的语义错误码；成功时为 undefined */
	errorCode?: GitErrorCode;
}

/** runGit 可选行为开关 */
export interface GitRunOptions {
	/** 网络命令标记（push/pull/fetch）；命令已统一不设固定超时，仅作语义标识保留 */
	network?: boolean;
	/** 仓库根标识：用于日志缓冲分组与事件广播，缺省不记录 */
	rootKey?: string;
	/** 静默执行：不广播 gitCommand 事件（后台自动抓取等不打扰用户的操作） */
	silent?: boolean;
	/** 单次命令超时（毫秒）：缺省不设超时，仅后台只读命令按需指定以限制长尾阻塞 */
	timeoutMs?: number;
}

/** 从 stderr 提取用户可读错误（取首个有意义行） */
export function readableError(stderr: string): string {
	const line = (stderr ?? '')
		.split(/\r?\n/)
		.map((l) => l.trim())
		.find((l) => l.length > 0 && !l.startsWith('hint:'));
	return line ?? 'git command failed';
}

/**
 * 记录一次命令执行：写入仓库日志环形缓冲，并在非静默模式下广播 gitCommand 事件。
 * 广播失败不得影响命令结果（事件通道异常一律吞掉）。
 */
function recordGitCommand(
	rootKey: string | undefined,
	entry: Omit<GitLogEntry, 'timestamp'>,
	broadcast: boolean,
): void {
	if (!rootKey) {
		return;
	}
	const logged = appendGitLogEntry(entry);
	if (!broadcast) {
		return;
	}
	// info 动态引入窗口广播模块：避免把窗口/应用层依赖拉进 git 纯执行链（单测与冷启动路径）
	void import('../../../routerWin/ide/yunaAppWindow')
		.then(({ broadcastToYunaWindows }) => {
			broadcastToYunaWindows('yuna-shell:gitCommand', logged);
		})
		.catch(() => {
			// 事件广播失败不阻断命令结果
		});
}

/** 在指定 cwd 执行 git 命令（无仓库/执行失败均返回结构化错误，含耗时、退出码与语义码） */
export async function runGit(
	cwd: string,
	args: string[],
	options: boolean | GitRunOptions = false,
): Promise<GitRunResult> {
	// info 第三参数兼容历史布尔签名（true 表示网络命令超时档位）
	const opts: GitRunOptions = typeof options === 'boolean' ? { network: options } : options;
	// 关闭 core.quotepath：中文等非 ASCII 路径按 UTF-8 原文输出，避免八进制转义破坏显示与路径匹配
	const fullArgs = ['-c', 'core.quotepath=false', ...args];
	const startedAt = Date.now();
	// info 命令回显与参数在 start/end 两个阶段共用
	const base = { command: formatGitCommand(args), args: [...args] };
	if (opts.rootKey) {
		recordGitCommand(
			opts.rootKey,
			{ rootKey: opts.rootKey, phase: 'start', durationMs: 0, ...base },
			!opts.silent,
		);
	}
	// info 登记可中止键（仅非静默且带 rootKey 的 UI 命令；供 git:abortCommand 中止进行中的提交等）
	const abortKey = opts.rootKey && !opts.silent ? opts.rootKey : undefined;
	// info 仅显式指定正整数超时才传递 timeout，网络命令保持无超时语义
	const timeout = typeof opts.timeoutMs === 'number' && opts.timeoutMs > 0 ? opts.timeoutMs : undefined;
	try {
		const res = (await execFileAsync(
			'git',
			fullArgs,
			{
				cwd,
				maxBuffer: 16 * 1024 * 1024,
				windowsHide: true,
				env: buildGitEnv(),
				...(timeout !== undefined ? { timeout } : {}),
			},
			abortKey,
		)) as { stdout?: string; stderr?: string };
		const result: GitRunResult = {
			ok: true,
			stdout: res.stdout ?? '',
			stderr: res.stderr ?? '',
			exitCode: 0,
			durationMs: Date.now() - startedAt,
			...base,
		};
		if (opts.rootKey) {
			recordGitCommand(
				opts.rootKey,
				{
					rootKey: opts.rootKey,
					phase: 'end',
					ok: true,
					stdout: result.stdout,
					stderr: result.stderr,
					exitCode: 0,
					durationMs: result.durationMs,
					...base,
				},
				!opts.silent,
			);
		}
		// info 写命令成功后仓库状态可能已变化：失效探测缓存，下一次读取重新探测
		if (isMutatingGitCommand(args)) {
			invalidateGitProbeCache(cwd);
		}
		return result;
	} catch (err) {
		const e = err as { stderr?: string; stdout?: string; message?: string; code?: number | string };
		const stderr = (e.stderr ?? e.message ?? 'git command failed').toString();
		const stdout = (e.stdout ?? '').toString();
		// info execFile 的 code 可能是数字退出码，也可能是 spawn 错误码字符串（如 ENOENT）
		const exitCode = typeof e.code === 'number' ? e.code : null;
		const result: GitRunResult = {
			ok: false,
			stdout,
			stderr,
			exitCode,
			durationMs: Date.now() - startedAt,
			...base,
			errorCode: classifyGitErrorCode(stderr),
		};
		if (opts.rootKey) {
			recordGitCommand(
				opts.rootKey,
				{
					rootKey: opts.rootKey,
					phase: 'end',
					ok: false,
					stdout,
					stderr,
					exitCode,
					errorCode: result.errorCode,
					durationMs: result.durationMs,
					...base,
				},
				!opts.silent,
			);
		}
		// info 写命令即便失败也可能留下部分状态变化：同样失效探测缓存
		if (isMutatingGitCommand(args)) {
			invalidateGitProbeCache(cwd);
		}
		return result;
	}
}
