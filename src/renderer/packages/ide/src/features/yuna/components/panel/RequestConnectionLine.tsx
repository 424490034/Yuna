/**
 * 流式请求连接线：pending 回复无进度时展示请求相位（等待响应/重试倒计时/等待首事件/无数据），
 * 恢复出数据后收起；请求落定若发生重试或长静默，保留一条静默提示。数据源为 request_trace 快照。
 */
import { useEffect, useMemo, useState } from 'react';
import type { TFunction } from '../../i18n';
import { useAutoRetryStatus } from '../../hooks/autoRetryStore';
import { useRequestTrace } from '../../hooks/requestTraceStore';
import {
	useLiveAssistantBlocks,
	useStreaming,
	useStreamingThinking,
} from '../../utils/streamingStore';
import {
	REQUEST_SILENCE_WARN_MS,
	computeRequestPhase,
	requestNoteParts,
	shouldShowLiveLine,
	type RequestNotePart,
	type RequestPhase,
} from '../../utils/requestTracePhase';

type Props = {
	/** 翻译函数 */
	t: TFunction;
	/** 当前会话线程 id */
	threadId: string;
	/** 是否正在等待回复 */
	awaitingReply: boolean;
};

/** 整秒（连接线计数不抖十分位） */
function wholeSeconds(ms: number): number {
	return Math.max(0, Math.floor(ms / 1000));
}

/** 相位文案 */
function phaseText(t: TFunction, phase: RequestPhase): string {
	switch (phase.kind) {
		case 'sent':
			return phase.attempt > 1
				? t('agent.requestTrace.sentAttempt', {
						attempt: phase.attempt,
						seconds: wholeSeconds(phase.sinceMs),
					})
				: t('agent.requestTrace.sent', { seconds: wholeSeconds(phase.sinceMs) });
		case 'waiting':
			return t('agent.requestTrace.waiting', {
				status: phase.status !== undefined ? ` ${phase.status}` : '',
				seconds: wholeSeconds(phase.sinceMs),
			});
		case 'receiving':
			return t('agent.requestTrace.receiving', { count: phase.frames });
		case 'silent':
			return (
				t('agent.requestTrace.silent', { seconds: wholeSeconds(phase.silenceMs) }) +
				(phase.pingAgoMs !== undefined
					? ` · ${t('agent.requestTrace.pingAgo', { seconds: wholeSeconds(phase.pingAgoMs) })}`
					: '')
			);
		case 'retrying':
			return t('agent.requestTrace.retrying', { seconds: wholeSeconds(phase.remainingMs) });
		case 'ended':
			return t('agent.requestTrace.ended', { seconds: wholeSeconds(phase.agoMs) });
	}
}

/** 落定提示文案 */
function noteText(t: TFunction, parts: RequestNotePart[]): string {
	return parts
		.map((part) =>
			part.kind === 'retries'
				? part.cause
					? t('agent.requestTrace.noteRetriesCause', { count: part.count, cause: part.cause })
					: t('agent.requestTrace.noteRetries', { count: part.count })
				: t('agent.requestTrace.noteSilence', { seconds: wholeSeconds(part.ms) }),
		)
		.join(' · ');
}

/** 流式请求连接线组件（无追踪零痕迹） */
export function RequestConnectionLine({ t, threadId, awaitingReply }: Props) {
	const trace = useRequestTrace(threadId);
	const retry = useAutoRetryStatus(threadId);
	const streaming = useStreaming();
	const streamingThinking = useStreamingThinking();
	const liveAssistantBlocks = useLiveAssistantBlocks();
	// info 存活期间每秒推进一次相位（无数据时长/倒计时刷新）
	const [nowMs, setNowMs] = useState(() => Date.now());
	const live = trace != null && trace.endedAt === undefined;

	useEffect(() => {
		if (!live) {
			return;
		}
		setNowMs(Date.now());
		const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
		return () => window.clearInterval(timer);
	}, [live]);

	// info 是否已有可展示产出：有产出且持续接收时连接线收起
	const hasContent = useMemo(
		() =>
			streaming.trim() !== '' ||
			streamingThinking.trim() !== '' ||
			liveAssistantBlocks.blocks.length > 0,
		[streaming, streamingThinking, liveAssistantBlocks],
	);

	// info 当前相位
	const phase = useMemo(
		() => (trace ? computeRequestPhase(trace, retry, nowMs) : null),
		[trace, retry, nowMs],
	);

	// info 落定提示片段（重试/长静默）
	const noteParts = useMemo(
		() => (trace && trace.endedAt !== undefined ? requestNoteParts(trace) : []),
		[trace],
	);

	if (!trace || !phase) {
		return null;
	}

	const showLine =
		awaitingReply && shouldShowLiveLine(trace, phase, hasContent, nowMs);
	if (showLine) {
		const warn =
			phase.kind === 'retrying' ||
			(phase.kind === 'silent' && phase.silenceMs >= REQUEST_SILENCE_WARN_MS);
		return (
			<div
				className={`ref-request-line${warn ? ' ref-request-line--warning' : ''}`}
				role="status"
				aria-live="polite"
			>
				<span className="ref-request-line__spinner" aria-hidden />
				<span className="ref-request-line__text">{phaseText(t, phase)}</span>
			</div>
		);
	}

	if (!awaitingReply && noteParts.length > 0) {
		return (
			<div className="ref-request-line ref-request-line--note" role="status">
				<span className="ref-request-line__note">{noteText(t, noteParts)}</span>
			</div>
		);
	}

	return null;
}
