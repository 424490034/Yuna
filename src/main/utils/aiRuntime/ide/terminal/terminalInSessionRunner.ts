/**
 * terminalInSessionRunner — 终端会话内「执行命令并等待完成」内核。
 *
 * 纯逻辑模块：会话读写通过注入式适配器（TerminalSessionAdapter）完成，
 * 因此可在无真实 pty 的环境下单测。完成判定依赖完成探针回显的标记，
 * 退出码与工作目录一并从标记解析；输出返回前剥离 ANSI 控制序列与探针痕迹。
 */

import { isPureCdCommand } from '../chat/persistentShellCdCore';
import { extractLeadingCdCwd } from '../chat/workspaceCwdCore';
import { stripAnsiControlSequences } from './ansiStripCore';
import {
	buildCwdProbe,
	buildDoneProbe,
	buildExitCodeReset,
	parseCwdMarker,
	parseDoneMarker,
	stripProbeArtifacts,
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
	/** 会话退出码（会话已退出时有效） */
	exitCode?: () => number | null;
};

/** 会话内执行选项 */
export type InSessionRunOptions = {
	/** 等待完成的上限（毫秒） */
	timeoutMs: number;
	/** 输出缓冲上限（字节；超出时保留尾部） */
	maxBufferBytes?: number;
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
	/** 读回的工作目录（纯 cd 或前导 cd 命令读回） */
	cwd: string | null;
	/** 工作目录是否已解析出来 */
	cwdResolved: boolean;
};

/** 输出缓冲缺省上限（字节；与会话环形缓冲同量级） */
const DEFAULT_MAX_BUFFER_BYTES = 256 * 1024;

/** 探针标记随机后缀（避免与命令输出撞车） */
function makeToken(): string {
	return Math.random().toString(36).slice(2, 10);
}

/**
 * 等待完成标记出现或会话退出。
 *
 * @param timeoutMs 本次等待的剩余预算（毫秒）
 * @param isReady 完成条件（完成标记已出现）
 * @param isAlive 会话存活判定
 * @returns 结束原因：完成 / 会话退出 / 预算耗尽
 */
async function waitForCompletion(
	timeoutMs: number,
	isReady: () => boolean,
	isAlive: () => boolean,
): Promise<'ready' | 'session_exited' | 'timeout'> {
	const started = Date.now();
	while (!isReady()) {
		// info 会话已退出：探针不会再回显，立即结束等待
		if (!isAlive()) {
			return 'session_exited';
		}
		if (Date.now() - started >= timeoutMs) {
			return 'timeout';
		}
		await new Promise((resolve) => setTimeout(resolve, 30));
	}
	return 'ready';
}

/**
 * 在既有会话内执行命令并等待完成。
 *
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
			cwdResolved: false,
		};
	}
	const maxBufferBytes = options.maxBufferBytes ?? DEFAULT_MAX_BUFFER_BYTES;
	let buffer = '';
	const dispose = adapter.onOutput((chunk) => {
		buffer += chunk;
		// info 缓冲封顶：超限时丢头部保尾部（与会话环形缓冲同策略）
		if (buffer.length > maxBufferBytes) {
			buffer = buffer.slice(buffer.length - maxBufferBytes);
		}
	});
	// info 单一截止时刻：完成等待与目录探针共用同一预算，总耗时不超 timeout
	const deadline = Date.now() + options.timeoutMs;
	const remaining = (): number => Math.max(0, deadline - Date.now());
	try {
		// info 退出码重置先行（仅 PowerShell 需要）：避免读到上一条命令的残留退出码
		const reset = buildExitCodeReset(adapter.shellFamily, token);
		// info 探针产物清单（仅探针命令本身）：用户命令的回显保留在输出中，
		// info 其内容可能与命令文本相同（如输出里恰好出现同名文件），按整串剔除会误删
		const probes: string[] = [];
		if (reset) {
			if (!adapter.writeLine(reset)) {
				return failedResult(adapter);
			}
			probes.push(reset);
		}
		// info 命令与探针分两行提交：命令先执行，探针后执行并回显上一条命令的退出码
		if (!adapter.writeLine(command)) {
			return failedResult(adapter);
		}
		if (!adapter.writeLine(doneProbe)) {
			return failedResult(adapter);
		}
		probes.push(doneProbe);
		// info 就绪条件：完成标记出现（数字退出码）或行首的退出码缺失标记
		const waitOutcome = await waitForCompletion(
			remaining(),
			() => parseDoneMarker(buffer, token).state !== 'absent',
			() => adapter.isAlive?.() !== false,
		);
		const done = parseDoneMarker(buffer, token);
		if (done.state === 'absent') {
			// info 会话已退出：命令终止了会话本身（如 `exit`），探针未能回显
			const sessionExited = waitOutcome === 'session_exited' || adapter.isAlive?.() === false;
			return {
				exitCode: sessionExited ? (adapter.exitCode?.() ?? null) : null,
				output: cleanOutput(buffer, token, probes),
				completed: false,
				timedOut: !sessionExited,
				sessionExited,
				missingExitCode: false,
				cwd: null,
				cwdResolved: false,
			};
		}
		if (done.state === 'missingExitCode') {
			return {
				exitCode: null,
				output: cleanOutput(buffer, token, probes),
				completed: false,
				timedOut: false,
				sessionExited: false,
				missingExitCode: true,
				cwd: null,
				cwdResolved: false,
			};
		}
		// info 纯 cd 或前导 cd（`cd x && …` / `cd x; …`）：追加工作目录探针，
		// info 读回该会话的真实工作目录（`;` 目标不存在时 shell 不改目录，探针结果同样准确）
		let cwd: string | null = null;
		const changesDirectory = isPureCdCommand(command) || extractLeadingCdCwd(command) !== null;
		if (changesDirectory) {
			const cwdProbe = buildCwdProbe(adapter.shellFamily, token);
			if (cwdProbe) {
				const cwdStart = buffer.length;
				if (!adapter.writeLine(cwdProbe)) {
					return failedResult(adapter);
				}
				probes.push(cwdProbe);
				await waitForCompletion(
					remaining(),
					() => parseCwdMarker(buffer, token).found,
					() => adapter.isAlive?.() !== false,
				);
				// info 只在探针之后新产生的输出里找目录标记（避免误取上一条命令的标记）
				cwd = parseCwdMarker(buffer.slice(cwdStart), token).cwd;
			}
		}
		return {
			exitCode: done.exitCode,
			output: cleanOutput(buffer, token, probes),
			completed: true,
			timedOut: false,
			sessionExited: false,
			missingExitCode: false,
			cwd,
			cwdResolved: cwd !== null,
		};	} finally {
		dispose();
	}
}

	// info 写入失败时的结果（会话已死或写入被拒）
function failedResult(adapter: TerminalSessionAdapter): InSessionRunResult {
	return {
		exitCode: adapter.exitCode?.() ?? null,
		output: '',
		completed: false,
		timedOut: false,
		sessionExited: adapter.isAlive?.() === false,
		missingExitCode: false,
		cwd: null,
		cwdResolved: false,
	};
}

/** 清理输出：剥离 ANSI 控制序列与探针痕迹 */
function cleanOutput(buffer: string, token: string, probes: readonly string[]): string {
	// info 先剥 ANSI：探针回显在 conpty 下被 PSReadLine 插入着色码，
	// info 剥色后才能与探针原文精确匹配（按整行剔除会连带丢掉用户输出）
	return stripProbeArtifacts(stripAnsiControlSequences(buffer), token, probes).trim();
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
