/**
 * 流式请求连接线：pending 回复无进度时展示请求相位（等待响应/重试倒计时/等待首事件/无数据），
 * 恢复出数据后收起；请求落定若发生重试或长静默，保留一条静默提示。数据源为 request_trace 快照。
 *
 * 注意：agent / plan 拆分布局的过程区壳头已把同一份状态并进「正在思考（…）」，
 * 该组件只在这些布局之外（整段渲染的单气泡）作为独立状态行使用，避免同屏两处重复。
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
} from '../../utils/requestTracePhase';
import { formatRequestNoteText, formatRequestPhaseText } from '../../utils/requestStatusText';

type Props = {
	/** 翻译函数 */
	t: TFunction;
	/** 当前会话线程 id */
	threadId: string;
	/** 是否正在等待回复 */
	awaitingReply: boolean;
};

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
				<span className="ref-request-line__text">{formatRequestPhaseText(t, phase)}</span>
			</div>
		);
	}

	if (!awaitingReply && noteParts.length > 0) {
		return (
			<div className="ref-request-line ref-request-line--note" role="status">
				<span className="ref-request-line__note">{formatRequestNoteText(t, noteParts)}</span>
			</div>
		);
	}

	return null;
}
