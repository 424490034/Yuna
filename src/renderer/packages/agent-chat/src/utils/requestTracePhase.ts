/**
 * 请求诊断相位的纯计算：把主进程追踪快照换算成连接线展示相位与静默提示。
 * 仅做纯函数换算，文案与渲染由连接线组件按 i18n 组装。
 */
import type { AutoRetryStatusSnapshot } from '../hooks/autoRetryStore';
import type { RequestTraceSnapshot } from '../types/ipcTypes';

/** 无进度后展示连接线的等待门槛（毫秒） */
export const REQUEST_LINE_DELAY_MS = 20_000;
/** 静默告警门槛（毫秒）；达到后连接线转警示色 */
export const REQUEST_SILENCE_WARN_MS = 30_000;
/** 落定后仍保留静默提示的门槛（毫秒） */
export const REQUEST_SILENCE_RECORD_MS = 60_000;

/** 请求当前相位 */
export type RequestPhase =
	| { kind: 'ended'; agoMs: number }
	| { kind: 'retrying'; remainingMs: number; attempt: number; maxAttempts: number }
	| { kind: 'sent'; sinceMs: number; attempt: number }
	| { kind: 'waiting'; sinceMs: number; status?: number }
	| { kind: 'receiving'; frames: number }
	| { kind: 'silent'; silenceMs: number; pingAgoMs?: number };

/** 落定提示片段 */
export type RequestNotePart =
	| { kind: 'retries'; count: number; cause?: string }
	| { kind: 'silence'; ms: number };

/** 换算请求相位：落定 / 重试倒计时 / 等待响应 / 等待首事件 / 接收中 / 无数据 */
export function computeRequestPhase(
	trace: RequestTraceSnapshot,
	retry: AutoRetryStatusSnapshot | null,
	now: number,
): RequestPhase {
	if (trace.endedAt !== undefined) {
		return { kind: 'ended', agoMs: Math.max(0, now - trace.endedAt) };
	}
	if (retry) {
		const remainingMs =
			retry.deadlineEpochMs !== undefined ? Math.max(0, retry.deadlineEpochMs - now) : 0;
		return { kind: 'retrying', remainingMs, attempt: retry.attempt, maxAttempts: retry.maxAttempts };
	}
	const lastFrame = trace.lastFrameAt;
	if (lastFrame === undefined) {
		const response = trace.response;
		return response
			? { kind: 'waiting', sinceMs: Math.max(0, now - response.at), status: response.status }
			: { kind: 'sent', sinceMs: Math.max(0, now - trace.startedAt), attempt: trace.attempt };
	}
	const silenceMs = Math.max(0, now - lastFrame);
	if (silenceMs < REQUEST_LINE_DELAY_MS) {
		return { kind: 'receiving', frames: trace.frames };
	}
	const ping = trace.lastPingAt;
	const pingAgoMs = ping !== undefined && ping > lastFrame ? now - ping : undefined;
	return { kind: 'silent', silenceMs, pingAgoMs };
}

/**
 * 连接线是否展示：请求存活、且（无任何产出已超过等待门槛，或已静默超过门槛）。
 * 有产出且在持续接收时收起；重试倒计时在有产出时交由 composer 状态行呈现。
 */
export function shouldShowLiveLine(
	trace: RequestTraceSnapshot,
	phase: RequestPhase,
	hasContent: boolean,
	now: number,
): boolean {
	if (trace.endedAt !== undefined) return false;
	if (phase.kind === 'silent') return true;
	if (phase.kind === 'receiving' || phase.kind === 'ended') return false;
	const due = now - trace.startedAt >= REQUEST_LINE_DELAY_MS;
	return due && !hasContent;
}

/** 落定提示片段：发生重试或长静默时给出，供保留提示 */
export function requestNoteParts(trace: RequestTraceSnapshot): RequestNotePart[] {
	const parts: RequestNotePart[] = [];
	if (trace.retries.length > 0) {
		const last = trace.retries[trace.retries.length - 1];
		const cause = last.status !== undefined ? String(last.status) : last.reason;
		parts.push({ kind: 'retries', count: trace.retries.length, cause });
	}
	const open = trace.lastFrameAt ?? trace.response?.at;
	const tail = trace.endedAt;
	const openSilence = open !== undefined && tail !== undefined ? tail - open : 0;
	const longest = Math.max(trace.longestGapMs, openSilence);
	if (longest >= REQUEST_SILENCE_RECORD_MS) {
		parts.push({ kind: 'silence', ms: longest });
	}
	return parts;
}

/** 快照是否带落定提示（重试或长静默） */
export function hasRequestNote(trace: RequestTraceSnapshot): boolean {
	return trace.retries.length > 0 || trace.longestGapMs >= REQUEST_SILENCE_RECORD_MS;
}
