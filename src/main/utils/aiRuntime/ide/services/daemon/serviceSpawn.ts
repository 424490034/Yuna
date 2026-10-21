/**
 * serviceSpawn — 服务拉起方案与就绪探测。
 *
 * 三种承载形态：
 * - 管道（pipe）：受监管，标准输入输出走管道
 * - PTY：受监管，分配伪终端（交互式程序需要）
 * - 脱离（detached）：独立进程，脱离守护进程运行，标准输入忽略、输出直连日志
 */

import net from 'node:net';

import type { DaemonSpec } from './protocolTypes';

/** 服务承载形态 */
export type DaemonCarrier = 'pipe' | 'pty' | 'detached';

/** 拉起方案 */
export type ServiceSpawnPlan = {
	/** 承载形态 */
	carrier: DaemonCarrier;
	/** 可执行程序路径 */
	command: string;
	/** 参数列表 */
	args: string[];
	/** 子进程选项 */
	options: {
		/** 工作目录 */
		cwd: string;
		/** 环境变量 */
		env: Record<string, string>;
		/** 是否脱离监管 */
		detached: boolean;
		/** 是否隐藏窗口（Windows） */
		windowsHide: boolean;
		/** 标准输入输出形态 */
		stdio: 'pipe' | 'ignore';
		/**
		 * 是否按原样传参（Windows）。
		 * 经 cmd.exe 承载命令时必须开启：Node 默认的参数引用会让 cmd 把
		 * `/c` 之后的引号当成自身语法的一部分，命令文本根本不会执行
		 * （进程立即以 0 退出、无任何输出）。
		 */
		windowsVerbatimArguments?: boolean;
		/**
		 * 是否脱离宿主进程组（POSIX 受监管形态）。
		 * 开启后子进程自成进程组：停止时可整组终止
		 * （`cmd /c` / `bash -lc` 的真实命令是孙进程，只杀直接子进程会留下孙进程）。
		 */
		detachedOnPosix?: boolean;
	};
	/** PTY 尺寸（仅 pty 形态） */
	ptySize?: { cols: number; rows: number };
	/** PTY 附加环境变量（仅 pty 形态） */
	ptyEnv?: Record<string, string>;
};

/** PTY 默认列数 */
const PTY_COLS = 120;

/** PTY 默认行数 */
const PTY_ROWS = 40;

/** Windows 批处理扩展名 */
const BATCH_EXTENSIONS = ['.bat', '.cmd'];

/**
 * 判定可执行程序是否为 cmd.exe（经其承载命令文本时需要按原样传参）。
 * @param application 可执行程序路径
 * @returns 是否为 cmd.exe
 */
function isCmdCarrier(application: string): boolean {
	const base = application.replace(/\\/g, '/').split('/').pop()?.toLowerCase() ?? '';
	return base === 'cmd' || base === 'cmd.exe';
}

/**
 * 按规格解析拉起方案。
 * @param input 输入（规格 + 目标平台）
 * @returns 拉起方案
 */
export function resolveServiceSpawnPlan(input: {
	spec: DaemonSpec;
	platform: NodeJS.Platform;
}): ServiceSpawnPlan {
	const { spec, platform } = input;
	const isWindows = platform === 'win32';
	if (spec.detached && spec.pty) {
		throw new Error('a detached service cannot allocate a PTY');
	}
	if (isWindows) {
		const lower = spec.application.toLowerCase();
		if (BATCH_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
			throw new Error(
				'Windows batch files require application "cmd.exe" with the batch path after "/c"',
			);
		}
	}
	const base = {
		command: spec.application,
		args: spec.args,
		options: {
			cwd: spec.cwd,
			env: spec.env,
			detached: spec.detached,
			windowsHide: isWindows,
			stdio: spec.detached ? ('ignore' as const) : ('pipe' as const),
			// info 经 cmd.exe 承载命令时按原样传参（Windows）
			...(isWindows && isCmdCarrier(spec.application)
				? { windowsVerbatimArguments: true as const }
				: {}),
			// info POSIX 受监管形态自成进程组：停止时可整组终止（避免留下孙进程）
			...(isWindows || spec.detached ? {} : { detachedOnPosix: true as const }),
		},
	};
	if (spec.detached) {
		return { ...base, carrier: 'detached' };
	}
	if (spec.pty) {
		return {
			...base,
			carrier: 'pty',
			ptySize: { cols: PTY_COLS, rows: PTY_ROWS },
			ptyEnv: { TERM: 'xterm-256color' },
		};
	}
	return { ...base, carrier: 'pipe' };
}

/**
 * 端口探测：能连上即视为就绪条件之一满足。
 * @param host 主机
 * @param port 端口
 * @param timeoutMs 连接超时（毫秒）
 * @returns 是否连通
 */
export function probePort(host: string, port: number, timeoutMs: number): Promise<boolean> {
	return new Promise((resolve) => {
		const socket = new net.Socket();
		let settled = false;
		const finish = (result: boolean): void => {
			if (settled) {
				return;
			}
			settled = true;
			socket.destroy();
			resolve(result);
		};
		socket.setTimeout(timeoutMs);
		socket.once('connect', () => finish(true));
		socket.once('timeout', () => finish(false));
		socket.once('error', () => finish(false));
		socket.connect(port, host);
	});
}

/**
 * 日志就绪正则匹配。
 * @param text 待匹配文本
 * @param pattern 正则表达式
 * @returns 是否命中与命中片段
 */
export function matchReadinessLog(
	text: string,
	pattern: string,
): { matched: boolean; match: string | null } {
	let regex: RegExp;
	try {
		regex = new RegExp(pattern, 'u');
	} catch (err) {
		throw new Error(
			`invalid readiness regex: ${err instanceof Error ? err.message : String(err)}`,
		);
	}
	const found = regex.exec(text);
	if (!found) {
		return { matched: false, match: null };
	}
	return { matched: true, match: found[0].slice(0, 500) };
}
