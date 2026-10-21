/**
 * daemonStateCore — 守护进程内服务记录的状态机与持久化序列化。
 *
 * 纯逻辑模块：状态流转规则、崩溃重启退避计算、快照序列化格式。
 * IO（写盘、拉起进程）由 daemonServer 负责。
 */

import type {
	DaemonSnapshot,
	DaemonSpec,
	DaemonState,
} from './protocolTypes';

/** 终态集合（不可再流转的状态） */
export const DAEMON_TERMINAL_STATES: readonly DaemonState[] = ['exited', 'failed'];

/** 崩溃重启退避基线（毫秒） */
export const DAEMON_RESTART_BACKOFF_BASE_MS = 1000;

/** 崩溃重启退避上限（毫秒） */
export const DAEMON_RESTART_MAX_DELAY_MS = 30_000;

/** 失败计数归零所需的稳定运行时长（毫秒） */
export const DAEMON_STABLE_UPTIME_MS = 30_000;

/** 退避指数上限（超过该次数后按上限计算） */
const BACKOFF_EXPONENT_CAP = 5;

/** 启动规格文件名 */
export const DAEMON_SPEC_FILE = 'spec.json';

/** 运行快照文件名 */
export const DAEMON_META_FILE = 'meta.json';

/** 服务记录 */
export type ManagedDaemon = {
	/** 启动规格 */
	spec: DaemonSpec;
	/** 运行快照 */
	snapshot: DaemonSnapshot;
	/** 连续失败次数（内存态） */
	consecutiveFailures: number;
	/** 是否已请求停止（停止后不再自动重启） */
	stopRequested: boolean;
	/** 本代序号（代次计数：隔离守护进程崩溃与服务进程崩溃的回调） */
	generation: number;
	/** 已落盘的规格序列化（用于跳过无变化的写盘） */
	persistedSpec?: string;
	/** 已落盘的元数据序列化 */
	persistedMeta?: string;
	/** 就绪正则 */
	readyPattern?: RegExp;
	/** 日志条件是否已满足 */
	logReady: boolean;
	/** 端口条件是否已满足 */
	portReady: boolean;
	/** 就绪探测的滚动缓冲 */
	readinessBuffer: string;
	/** 已产出日志字节数 */
	outputBytes: number;
};

/**
 * 判定状态是否为终态。
 * @param state 状态
 * @returns 是否终态
 */
export function isTerminalState(state: DaemonState): boolean {
	return DAEMON_TERMINAL_STATES.includes(state);
}

/**
 * 计算崩溃重启的退避时长。
 * @param consecutiveFailures 连续失败次数
 * @param baseMs 退避基线（毫秒）
 * @returns 退避时长（毫秒）
 */
export function computeRestartDelay(consecutiveFailures: number, baseMs: number): number {
	const exponent = Math.min(Math.max(consecutiveFailures, 0), BACKOFF_EXPONENT_CAP);
	return Math.min(baseMs * 2 ** exponent, DAEMON_RESTART_MAX_DELAY_MS);
}

/**
 * 依据运行时长推进连续失败计数：稳定运行足够久则归零。
 * @param consecutiveFailures 当前连续失败次数
 * @param uptimeMs 本次运行时长（毫秒）
 * @returns 推进后的连续失败次数
 */
export function advanceFailureCount(consecutiveFailures: number, uptimeMs: number): number {
	return uptimeMs >= DAEMON_STABLE_UPTIME_MS ? 0 : consecutiveFailures + 1;
}

/**
 * 判定是否应当自动重启。
 * @param input 判定输入
 * @returns 是否重启
 */
export function shouldRestart(input: {
	/** 重启策略 */
	policy: DaemonSpec['restart'];
	/** 是否已请求停止 */
	stopRequested: boolean;
	/** 退出码（无退出码视为异常终止） */
	exitCode?: number;
	/** 是否有异常 */
	hasError?: boolean;
	/** 守护进程是否正在关闭 */
	shuttingDown: boolean;
}): boolean {
	if (input.stopRequested || input.shuttingDown) {
		return false;
	}
	if (input.policy === 'always') {
		return true;
	}
	if (input.policy !== 'on-failure') {
		return false;
	}
	const failed =
		input.hasError === true || (input.exitCode !== undefined && input.exitCode !== 0);
	return failed;
}

/**
 * 序列化运行快照为落盘元数据。
 * @param record 服务记录
 * @returns 序列化文本
 */
export function serializeDaemonMeta(record: ManagedDaemon): string {
	return JSON.stringify({
		daemon: { ...record.snapshot },
		outputBytes: record.outputBytes,
	});
}

/**
 * 序列化启动规格。
 * @param spec 启动规格
 * @returns 序列化文本
 */
export function serializeDaemonSpec(spec: DaemonSpec): string {
	return JSON.stringify(spec);
}

/**
 * 反序列化落盘的运行元数据。
 * @param raw 原始文本
 * @returns 快照与已产出字节数；解析失败时为 null
 */
export function parseDaemonMeta(raw: string): { snapshot: DaemonSnapshot; outputBytes: number } | null {
	try {
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== 'object' || parsed === null) {
			return null;
		}
		const record = parsed as { daemon?: unknown; outputBytes?: unknown };
		if (typeof record.outputBytes !== 'number') {
			return null;
		}
		return { snapshot: record.daemon as DaemonSnapshot, outputBytes: record.outputBytes };
	} catch {
		// info 元数据损坏：按「无记录」处理，交由上层重新拉起
		return null;
	}
}
