/**
 * terminalInSessionRunner — 终端会话内「执行命令并等待完成」内核。
 *
 * 纯逻辑模块：会话读写通过注入式适配器（TerminalSessionAdapter）完成，
 * 因此可在无真实 pty 的环境下单测。完成判定依赖完成探针回显的标记，
 * 退出码与工作目录一并从标记解析；输出返回前剥离 ANSI 控制序列。
 */

import { isPureCdCommand } from '../chat/persistentShellCdCore';
import { stripAnsiControlSequences } from './ansiStripCore';
import {
	buildCwdProbe,
	buildDoneProbe,
	buildExitCodeReset,
	parseCwdMarker,
	parseDoneMarker,
	stripTokenLines,
	type TerminalShellFamily,
} from './terminalCommandRunnerCore';

/** 终端会话适配器（注入式；屏蔽真实 pty 依赖） */
export type TerminalSessionAdapter = {
	/** 会话 shell 语法族 */
	shellFamily: TerminalShellFamily;
	/** 向会话提交一行命令（实现方负责按平台补行结束符） */
	writeLine: (text: string) => boolean;
	/** 订阅输出增量，返回注销函数 */
	onOutput: (handler: (chunk: string) => void) => () => void;
	/** 会话是否仍存活（用于区分「会话退出」与「超时未完成」） */
	isAlive?: () => boolean;
};

/** 会话内执行选项 */
export type InSessionRunOptions = {
	/** 等待完成的上限（毫秒） */
	timeoutMs: number;
	/** 探针标记后缀（缺省随机生成；仅供单测固定标记使用） */
	token?: string;
};

/** 会话内执行结果 */
export type InSessionRunResult = {
	/** 退出码（未完成时为 null） */
	exitCode: number | null;
	/** 去除探针与 ANSI 后的输出 */
	output: string;
	/** 是否观察到完成标记 */
	completed: boolean;
	/** 是否因超时未完成 */
	timedOut: boolean;
	/** 会话在等待期间退出（命令终止了会话本身，如 `exit`） */
	sessionExited: boolean;
	/** 命令结束但退出码不可解析（硬错误） */
	missingExitCode: boolean;
	/** 读回的工作目录（仅纯 cd 命令读回） */
	cwd: string | null;
	/** 工作目录是否发生变化 */
	cwdChanged: boolean;
};

/** 探针标记随机后缀（避免与命令输出撞车） */
function makeToken(): string {
	return Math.random().toString(36).slice(2, 10);
}

/** 等待条件满足（轮询累积缓冲） */
async function waitUntil(timeoutMs: number, isReady: () => boolean): Promise<void> {
	const started = Date.now();
	while (!isReady()) {
		if (Date.now() - started >= timeoutMs) {
			return;
		}
		await new Promise((resolve) => setTimeout(resolve, 30));
	}
}

/**
 * 在既有会话内执行命令并等待完成。
 * @param adapter 会话适配器
 * @param command 命令文本
 * @param options 执行选项
 * @returns 执行结果
 */
export async function runInSession(
	adapter: TerminalSessionAdapter,
	command: string,
	options: InSessionRunOptions,
): Promise<InSessionRunResult> {
	const token = options.token ?? makeToken();
	const doneProbe = buildDoneProbe(adapter.shellFamily, token);
	if (!doneProbe) {
		return {
			exitCode: null,
			output: '',
			completed: false,
			timedOut: false,
			sessionExited: false,
			missingExitCode: false,
			cwd: null,
			cwdChanged: false,
		};
	}
	let buffer = '';
	const dispose = adapter.onOutput((chunk) => {
		buffer += chunk;
	});
	try {
		// info 退出码重置先行（仅 PowerShell 需要）：避免读到上一条命令的残留退出码
		const reset = buildExitCodeReset(adapter.shellFamily, token);
		if (reset) {
			adapter.writeLine(reset);
		}
		// info 命令与探针分两行提交：命令先执行，探针后执行并回显上一条命令的退出码
		adapter.writeLine(command);
		adapter.writeLine(doneProbe);
		// info 等待完成标记：会话退出（命令终止会话本身）也作为终止条件
		await waitUntil(options.timeoutMs, () => {
			if (parseDoneMarker(buffer, token).state !== 'absent') {
				return true;
			}
			return adapter.isAlive?.() === false;
		});
		const done = parseDoneMarker(buffer, token);
		if (done.state === 'absent') {
			// info 会话已退出：命令终止了会话本身（如 `exit`），探针未能回显
			const sessionExited = adapter.isAlive?.() === false;
			return {
				exitCode: null,
				output: stripAnsiControlSequences(stripTokenLines(buffer, token)).trim(),
				completed: false,
				timedOut: !sessionExited,
				sessionExited,
				missingExitCode: false,
				cwd: null,
				cwdChanged: false,
			};
		}
		if (done.state === 'missingExitCode') {
			return {
				exitCode: null,
				output: stripAnsiControlSequences(stripTokenLines(buffer, token)).trim(),
				completed: false,
				timedOut: false,
				sessionExited: false,
				missingExitCode: true,
				cwd: null,
				cwdChanged: false,
			};
		}
		// info 纯 cd 命令：追加工作目录探针，读回该会话的真实工作目录
		// info 探针与完成标记前缀不同，标记可在同一缓冲内直接定位，无需清空缓冲
		let cwd: string | null = null;
		if (isPureCdCommand(command)) {
			const cwdProbe = buildCwdProbe(adapter.shellFamily, token);
			if (cwdProbe) {
				adapter.writeLine(cwdProbe);
				await waitUntil(options.timeoutMs, () => parseCwdMarker(buffer, token).found);
				cwd = parseCwdMarker(buffer, token).cwd;
			}
		}
		return {
			exitCode: done.exitCode,
			output: stripAnsiControlSequences(stripTokenLines(buffer, token)).trim(),
			completed: true,
			timedOut: false,
			sessionExited: false,
			missingExitCode: false,
			cwd,
			cwdChanged: cwd !== null,
		};
	} finally {
		dispose();
	}
}

/** 同会话串行队列 */
export type InSessionQueue = {
	/** 排队执行任务 */
	run: <T>(task: () => Promise<T>) => Promise<T>;
	/** 当前排队（含执行中）任务数（用于告知调用方其请求在排队） */
	pendingCount: () => number;
};

/**
 * 创建同会话串行队列：并发提交的任务按提交顺序依次执行。
 * @returns 队列实例
 */
export function createInSessionQueue(): InSessionQueue {
	let tail: Promise<unknown> = Promise.resolve();
	let pending = 0;
	return {
		run: <T>(task: () => Promise<T>): Promise<T> => {
			pending += 1;
			const result = tail.then(task, task);
			// info 计数递减挂在 result 上：先于调用方 await 的后续微任务执行
			tail = result.then(
				() => {
					pending -= 1;
				},
				() => {
					pending -= 1;
				},
			);
			return result;
		},
		pendingCount: () => pending,
	};
}
