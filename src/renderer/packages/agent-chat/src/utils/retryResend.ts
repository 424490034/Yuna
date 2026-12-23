import { isAsideChatMessage, type ChatMessage } from '../types/threadTypes';
import type { UserMessagePart } from './messageParts';
import { partsToSegments } from './messageParts';
import { newSegmentId, userMessageToSegments, type ComposerSegment } from './composerSegments';

/** 重试定位参数（消息列表 + 失败助手位置/稳定 id） */
export interface ResolveRetryTargetParams {
	/** 当前宿主消息列表 */
	messages: ChatMessage[];
	/** 失败助手消息在展示列表中的下标 */
	assistantMessageIndex: number;
	/** 失败助手消息稳定 id（优先按 id 定位，规避展示列表与宿主列表下标错位） */
	assistantMessageId?: string;
}

/** 重试定位结果（用户消息下标 + 消息本体） */
export interface RetryUserMessageTarget {
	/** 用户消息在宿主列表中的下标 */
	userIndex: number;
	/** 用户消息本体 */
	userMessage: ChatMessage;
}

/**
 * 解析失败轮对应的可重发用户消息。
 * 展示列表可能因折叠/过滤与宿主列表下标不一致，故优先按助手消息 id 定位；
 * 下标越界时夹取到合法范围，找不到前序用户消息时回落最近一条非 aside 用户消息。
 */
export function resolveRetryUserMessage(params: ResolveRetryTargetParams): RetryUserMessageTarget | null {
	// 规范化消息列表（防御非数组输入）
	const list = Array.isArray(params.messages) ? params.messages : [];
	if (list.length === 0) {
		return null;
	}
	// 按稳定 id 定位的助手下标（未命中为 -1）
	const idIndex = params.assistantMessageId
		? list.findIndex((message) => message?.id === params.assistantMessageId)
		: -1;
	// 最终助手下标：id 优先，缺失时夹取展示下标
	const assistantIndex =
		idIndex >= 0
			? idIndex
			: Math.max(0, Math.min(Math.trunc(params.assistantMessageIndex) || 0, list.length - 1));
	// 向前找最近一条可重发用户消息
	for (let i = assistantIndex - 1; i >= 0; i -= 1) {
		const message = list[i];
		if (message && message.role === 'user' && !isAsideChatMessage(message)) {
			return { userIndex: i, userMessage: message };
		}
	}
	// 失败助手之前无用户消息（异常序列）：回落到整列表最近一条可重发用户消息
	for (let i = list.length - 1; i >= 0; i -= 1) {
		const message = list[i];
		if (message && message.role === 'user' && !isAsideChatMessage(message)) {
			return { userIndex: i, userMessage: message };
		}
	}
	return null;
}

/** 内联重发片段构造参数 */
export interface BuildRetryResendSegmentsParams {
	/** 用户消息正文 */
	content: string;
	/** 用户消息结构化片段（可能缺失或含脏数据） */
	parts?: UserMessagePart[];
	/** 已注册 slash 命令名（解析旧消息正文用） */
	knownSlashCommands?: readonly string[];
}

/**
 * 构造内联重发片段：结构化 parts 优先，异常或缺省时回落到正文解析，最后兜底纯文本段。
 * 任一步骤抛错都不允许向上冒泡（否则会中断重试并顶崩渲染树）。
 */
export function buildRetryResendSegments(params: BuildRetryResendSegmentsParams): ComposerSegment[] {
	// 正文（缺失时按空串处理）
	const content = typeof params.content === 'string' ? params.content : '';
	if (Array.isArray(params.parts) && params.parts.length > 0) {
		try {
			// 过滤脏片段后重建（避免 null/缺 kind 的持久化数据直接抛错）
			const safeParts = params.parts.filter(
				(part): part is UserMessagePart => Boolean(part) && typeof (part as { kind?: unknown }).kind === 'string',
			);
			if (safeParts.length > 0) {
				return partsToSegments(safeParts);
			}
		} catch {
			// info parts 不可解析：继续走正文解析
		}
	}
	try {
		return userMessageToSegments(content, undefined, params.knownSlashCommands);
	} catch {
		// info 正文解析失败：兜底单段纯文本，保证输入框与发送键不空
		return content.trim().length > 0
			? [{ id: newSegmentId(), kind: 'text', text: content }]
			: [];
	}
}

/** 夹取重发下标到合法范围（null/非数/越界都不会产生负 slice） */
export function clampResendIndex(index: number | null, length: number): number {
	// 合法长度（负数/非数按 0 处理）
	const size = Number.isFinite(length) && length > 0 ? Math.trunc(length) : 0;
	if (index === null || !Number.isFinite(index)) {
		return size;
	}
	return Math.max(0, Math.min(Math.trunc(index), size));
}

/**
 * 外部 focus/线程切换是否需要重置内联重发态。
 * 同线程聚焦广播不得打断正在编辑的胶囊；空目标不迁移本地展示。
 */
export function shouldResetInlineResendOnThreadChange(
	currentThreadId: string | null,
	nextThreadId: string | null
): boolean {
	return Boolean(nextThreadId) && currentThreadId !== nextThreadId;
}
