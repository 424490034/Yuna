/**
 * waitKernelFormat — 等待结果文案格式化（纯逻辑）。
 */

import { waitLadderNextWindowMs, type WaitElapsedInfo } from './waitKernelLadder';

/** 等待结束原因 */
export type WaitOutcome = 'completed' | 'message' | 'timeout' | 'aborted';

/** 等待文案语言（缺省英文；中文用于中文会话与双语文案校验） */
export type WaitTextLocale = 'en' | 'zh-CN';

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
 * 超时说明：说明等的是谁、已等多久、当前档位与下一步可做什么。
 * @param input 等待对象与阶梯信息
 * @returns 单行说明
 */
export function formatWaitElapsedReport(input: {
	/** 等待对象（人类可读标签，禁止传内部 id） */
	subject: string;
	/** 本次实际等待时长（毫秒） */
	waitedMs: number;
	/** 本次阶梯级别 */
	rung: number;
	/** 下一次背靠背等待实际可获得的窗口（毫秒；缺省按阶梯推算） */
	nextWindowMs?: number;
	/** 文案语言（缺省英文） */
	locale?: WaitTextLocale;
}): string {
	const nextMs = input.nextWindowMs ?? waitLadderNextWindowMs(input.rung);
	const waited = formatWaitDuration(input.waitedMs);
	const next = formatWaitDuration(nextMs);
	if (input.locale === 'zh-CN') {
		return (
			`等待「${input.subject}」到达上限：已等待 ${waited}（第 ${input.rung} 档）；` +
			`可立即再次调用 wait，下一档最多等待 ${next}。`
		);
	}
	return (
		`Wait limit reached for ${input.subject} after ${waited} (rung ${input.rung}); ` +
		`call wait again right away to block up to ${next}.`
	);
}

/**
 * 连续空闲等待提醒：等待不是进展，并禁止用 sleep 任务延长等待。
 * @param waitedMs 连续空闲等待累计时长（毫秒）
 * @param locale 文案语言（缺省英文）
 * @returns 提醒文案
 */
export function formatWaitIdleNotice(waitedMs: number, locale: WaitTextLocale = 'en'): string {
	const waited = formatWaitDuration(waitedMs);
	if (locale === 'zh-CN') {
		return (
			`连续等待 ${waited} 仍无新结果。等待不是进展：每次响应都必须推进任务。` +
			'先把所有不依赖等待对象的工作做完；确实无事可做时再调用 wait，' +
			'绝不要启动 `sleep` 任务来延长等待。结果与消息会自动送达。'
		);
	}
	return (
		`Nothing new after ${waited} of back-to-back waits. ` +
		'Waiting is not progress: each response MUST advance the task. ' +
		'Make as much progress as you can on everything that does not need what you are waiting on; ' +
		'call wait again only once nothing else is left, and NEVER start `sleep` jobs to wait longer. ' +
		'Results and messages arrive on their own.'
	);
}

/**
 * 生成等待结束文案。
 * @param outcome 结束原因
 * @param subject 等待对象描述（人类可读标签，禁止传内部 id）
 * @param ladder 可选阶梯信息（超时时说明已等待时长与下次额度）
 * @param locale 文案语言（缺省英文）
 * @returns 文案
 */
export function formatWaitOutcome(
	outcome: WaitOutcome,
	subject?: string,
	ladder?: WaitElapsedInfo,
	locale: WaitTextLocale = 'en',
): string {
	const target = subject ?? (locale === 'zh-CN' ? '后台任务' : 'the background work');
	switch (outcome) {
		case 'completed':
			return locale === 'zh-CN' ? `等待结束（${target}）` : `wait finished for ${target}`;
		case 'message':
			return locale === 'zh-CN'
				? `收到新消息（${target}），等待被打断`
				: `a new message arrived for ${target}; the wait was interrupted`;
		case 'timeout':
			if (ladder) {
				return locale === 'zh-CN'
					? `${formatWaitElapsedReport({
							subject: target,
							waitedMs: ladder.waitedMs,
							rung: ladder.rung,
							...(ladder.nextWindowMs !== undefined
								? { nextWindowMs: ladder.nextWindowMs }
								: {}),
							locale,
						})} 工作可能仍在运行。`
					: `${formatWaitElapsedReport({
							subject: target,
							waitedMs: ladder.waitedMs,
							rung: ladder.rung,
							...(ladder.nextWindowMs !== undefined
								? { nextWindowMs: ladder.nextWindowMs }
								: {}),
							locale,
						})} The work may still be running.`;
			}
			return locale === 'zh-CN'
				? `等待「${target}」到达上限；工作可能仍在运行`
				: `wait limit reached for ${target}; the work may still be running`;
		case 'aborted':
			return locale === 'zh-CN' ? `等待已中止（${target}）` : `the wait was aborted for ${target}`;
		default:
			return locale === 'zh-CN' ? `等待结束（${target}）` : `wait finished for ${target}`;
	}
}
