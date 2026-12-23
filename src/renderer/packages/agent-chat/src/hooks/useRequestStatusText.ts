/**
 * 请求诊断状态文案订阅：把请求相位/落定异常换算成可并入「正在思考（…）」的短句。
 *
 * - `useLiveRequestStatusText`：等待回复期间按秒推进相位（等待响应 / 重试倒计时 / 静默），
 *   无进度时长达到门槛才返回文案，其余时刻返回 null（零痕迹）。
 * - `useSettledRequestNoteText`：请求落定后仍保留的异常记录（重试次数 / 长静默）。
 */
import { useEffect, useState } from 'react';
import type { TFunction } from '../i18n';
import {
	computeRequestPhase,
	requestNoteParts,
	shouldShowLiveLine,
} from '../utils/requestTracePhase';
import { formatRequestNoteText, formatRequestPhaseText } from '../utils/requestStatusText';
import {
	useLiveAssistantBlocks,
	useStreaming,
	useStreamingThinking,
} from '../utils/streamingStore';
import { useAutoRetryStatus } from './autoRetryStore';
import { useRequestTrace } from './requestTraceStore';

/**
 * 等待回复期间的请求相位文案。
 * 仅当「等待门槛已过且无产出」或「已静默」时返回，避免正常流式期间多出一句话。
 */
export function useLiveRequestStatusText(
	threadId: string | null,
	awaitingReply: boolean,
	t: TFunction,
): string | null {
	const trace = useRequestTrace(threadId);
	const retry = useAutoRetryStatus(threadId);
	const streaming = useStreaming();
	const streamingThinking = useStreamingThinking();
	const liveAssistantBlocks = useLiveAssistantBlocks();
	const [nowMs, setNowMs] = useState(() => Date.now());
	const live = awaitingReply && trace != null && trace.endedAt === undefined;

	// info 存活期间每秒推进一次相位（无数据时长/倒计时刷新），落定即停表
	useEffect(() => {
		if (!live) {
			return;
		}
		setNowMs(Date.now());
		const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
		return () => window.clearInterval(timer);
	}, [live]);

	if (!live || !trace) {
		return null;
	}
	const hasContent =
		streaming.trim() !== '' ||
		streamingThinking.trim() !== '' ||
		liveAssistantBlocks.blocks.length > 0;
	const phase = computeRequestPhase(trace, retry, nowMs);
	if (!shouldShowLiveLine(trace, phase, hasContent, nowMs)) {
		return null;
	}
	return formatRequestPhaseText(t, phase);
}

/** 请求落定后仍保留的异常提示文案（重试次数 / 长静默），无异常返回 null */
export function useSettledRequestNoteText(
	threadId: string | null,
	t: TFunction,
): string | null {
	const trace = useRequestTrace(threadId);
	if (!trace || trace.endedAt === undefined) {
		return null;
	}
	const parts = requestNoteParts(trace);
	if (parts.length === 0) {
		return null;
	}
	return formatRequestNoteText(t, parts);
}
