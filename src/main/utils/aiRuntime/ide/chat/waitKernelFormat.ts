/**
 * waitKernelFormat — 等待结果文案格式化（纯逻辑）。
 */

import { waitLadderNextWindowMs, type WaitElapsedInfo } from './waitKernelLadder';

/** 等待结束原因 */
export type WaitOutcome = 'completed' | 'message' | 'timeout' | 'aborted';

/**
 * 格式化等待时长（毫秒）。
 * @param ms 时长（毫秒）
 * @returns 可读时长
 */
export function formatWaitDuration(ms: number): string {
	const safe = Math.max(0, ms);
	if (safe < 1_000) {
		return `${Math.round(safe)}ms`;
	}
	const totalSeconds = safe / 1_000;
	if (totalSeconds < 60) {
		return `${totalSeconds.toFixed(1)}s`;
	}
	const minutes = Math.floor(totalSeconds / 60);
	const seconds = Math.round(totalSeconds - minutes * 60);
	return seconds === 0 ? `${minutes}m` : `${minutes}m${seconds}s`;
}

/**
 * 超时说明：本次已等待多久，紧接着再 wait 可等待多久。
 * @param input 说明对象与阶梯信息
 * @returns 单行说明
 */
export function formatWaitElapsedReport(input: {
	/** 说明对象 */
	what: string;
	/** 本次实际等待时长（毫秒） */
	waitedMs: number;
	/** 本次阶梯级别 */
	rung: number;
	/** 下一次背靠背等待实际可获得的窗口（毫秒；缺省按阶梯推算） */
	nextWindowMs?: number;
}): string {
	const nextMs = input.nextWindowMs ?? waitLadderNextWindowMs(input.rung);
	return `${input.what} after ${formatWaitDuration(input.waitedMs)}; a back-to-back wait allows up to ${formatWaitDuration(nextMs)}.`;
}

/**
 * 连续空闲等待提醒：等待不是进展，并禁止用 sleep 任务延长等待。
 * @param waitedMs 连续空闲等待累计时长（毫秒）
 * @returns 提醒文案
 */
export function formatWaitIdleNotice(waitedMs: number): string {
	return (
		`Nothing new after ${formatWaitDuration(waitedMs)} of back-to-back waits. ` +
		'Waiting is not progress: each response MUST advance the task. ' +
		'Make as much progress as you can on everything that does not need what you are waiting on; ' +
		'call wait again only once nothing else is left, and NEVER start `sleep` jobs to wait longer. ' +
		'Results and messages arrive on their own.'
	);
}

/**
 * 生成等待结束文案。
 * @param outcome 结束原因
 * @param subject 等待对象描述
 * @param ladder 可选阶梯信息（超时时说明已等待时长与下次额度）
 * @returns 文案
 */
export function formatWaitOutcome(
	outcome: WaitOutcome,
	subject?: string,
	ladder?: WaitElapsedInfo,
): string {
	const target = subject ? ` for ${subject}` : '';
	switch (outcome) {
		case 'completed':
			return `wait finished${target}`;
		case 'message':
			return `a new message arrived${target}; the wait was interrupted`;
		case 'timeout':
			if (ladder) {
				return `${formatWaitElapsedReport({
					what: `wait limit reached${target}`,
					waitedMs: ladder.waitedMs,
					rung: ladder.rung,
					...(ladder.nextWindowMs !== undefined
						? { nextWindowMs: ladder.nextWindowMs }
						: {}),
				})} The work may still be running.`;
			}
			return `wait limit reached${target}; the work may still be running`;
		case 'aborted':
			return `the wait was aborted${target}`;
		default:
			return `wait finished${target}`;
	}
}
