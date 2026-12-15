/**
 * 请求诊断文案组装：把请求相位与落定提示换算成短句。
 *
 * 纯函数、与渲染解耦：连接线与过程区壳头的括号补充共用同一份措辞，
 * 避免同一状态出现两套说法。
 */
import type { TFunction } from '../i18n';
import type { RequestNotePart, RequestPhase } from './requestTracePhase';

/** 整秒（状态计数不抖十分位） */
export function wholeRequestSeconds(ms: number): number {
	return Math.max(0, Math.floor(ms / 1000));
}

/** 实时相位文案 */
export function formatRequestPhaseText(t: TFunction, phase: RequestPhase): string {
	switch (phase.kind) {
		case 'sent':
			return phase.attempt > 1
				? t('agent.requestTrace.sentAttempt', {
						attempt: phase.attempt,
						seconds: wholeRequestSeconds(phase.sinceMs),
					})
				: t('agent.requestTrace.sent', { seconds: wholeRequestSeconds(phase.sinceMs) });
		case 'waiting':
			return t('agent.requestTrace.waiting', {
				status: phase.status !== undefined ? ` ${phase.status}` : '',
				seconds: wholeRequestSeconds(phase.sinceMs),
			});
		case 'receiving':
			return t('agent.requestTrace.receiving', { count: phase.frames });
		case 'silent':
			return (
				t('agent.requestTrace.silent', { seconds: wholeRequestSeconds(phase.silenceMs) }) +
				(phase.pingAgoMs !== undefined
					? ` · ${t('agent.requestTrace.pingAgo', { seconds: wholeRequestSeconds(phase.pingAgoMs) })}`
					: '')
			);
		case 'retrying':
			return t('agent.requestTrace.retrying', { seconds: wholeRequestSeconds(phase.remainingMs) });
		case 'ended':
			return t('agent.requestTrace.ended', { seconds: wholeRequestSeconds(phase.agoMs) });
	}
}

/** 落定提示文案（重试次数 / 长静默） */
export function formatRequestNoteText(t: TFunction, parts: RequestNotePart[]): string {
	return parts
		.map((part) =>
			part.kind === 'retries'
				? part.cause
					? t('agent.requestTrace.noteRetriesCause', { count: part.count, cause: part.cause })
					: t('agent.requestTrace.noteRetries', { count: part.count })
				: t('agent.requestTrace.noteSilence', { seconds: wholeRequestSeconds(part.ms) }),
		)
		.join(' · ');
}
