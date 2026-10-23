import type { AgentSessionSnapshotAgent } from '../types/agentSessionTypes';
import { isAsideChatMessage, type ChatMessage } from '../types/threadTypes';

/** 统一换行并去除首尾空白（去重比对用的归一化形态） */
function normalizeReplyContent(content: string): string {
	return content.replace(/\r\n?/g, '\n').trim();
}

/** 取子 Agent 最近一条有内容的 assistant 回复（空内容尾消息不算回复） */
function latestAssistantReply(agent: AgentSessionSnapshotAgent): string | null {
	for (let i = agent.messages.length - 1; i >= 0; i--) {
		const message = agent.messages[i];
		if (message?.role !== 'assistant') {
			continue;
		}
		const normalized = normalizeReplyContent(message.content);
		if (normalized) {
			return normalized;
		}
	}
	return null;
}

/** 找到最后一条真实用户消息下标（aside 投递消息不算，去重边界须落在真实用户消息上） */
function lastUserMessageIndex(messages: readonly ChatMessage[]): number {
	for (let i = messages.length - 1; i >= 0; i--) {
		const message = messages[i];
		if (message && message.role === 'user' && !isAsideChatMessage(message)) {
			return i;
		}
	}
	return -1;
}

/**
 * 找到当轮最后一条**有内容**的 assistant 消息下标（当轮结论）。
 * 空内容的尾消息（无文本收尾轮落下的空 assistant 消息）不充当结论，
 * 否则真正的输出会被判到结论之外而遭去重隐藏；一条都没有时返回 -1。
 */
function lastAssistantMessageIndex(messages: readonly ChatMessage[]): number {
	for (let i = messages.length - 1; i >= 0; i--) {
		const message = messages[i];
		if (message && message.role === 'assistant' && normalizeReplyContent(message.content)) {
			return i;
		}
	}
	return -1;
}

/**
 * 过滤主助手对子 Agent 回复的逐字复述（子 Agent 卡片已呈现原文时隐藏父级复述）。
 * 失败 / 中止状态不参与去重（异常说明必须可见）；当轮结论（最后一条有内容的 assistant）
 * 即便与子 Agent 回复相同也保留，避免回合收尾瞬间整轮内容被清空。
 */
export function filterDuplicateSubAgentReplies(
	messages: readonly ChatMessage[],
	agentsById: Record<string, AgentSessionSnapshotAgent> | null | undefined
): ChatMessage[] {
	const agents = Object.values(agentsById ?? {});
	if (agents.length === 0 || messages.length === 0) {
		return messages as ChatMessage[];
	}
	const hiddenReplies = new Set<string>();
	for (const agent of agents) {
		// info 失败与中止是独立的生命周期事实，不参与去重隐藏：
		// info 父级复述的失败/中止说明必须可见，否则用户只能从卡片标签得知子任务异常
		if (agent.status === 'failed' || agent.status === 'stopped') {
			continue;
		}
		const reply = latestAssistantReply(agent);
		if (reply) {
			hiddenReplies.add(reply);
		}
	}
	if (hiddenReplies.size === 0) {
		return messages as ChatMessage[];
	}
	const latestUserIndex = lastUserMessageIndex(messages);
	// info 当轮结论必须可见：最后一条有内容的 assistant 消息即便与子智能体回复逐字相同也不隐藏，
	// info 否则回合收尾瞬间整轮内容会被清空（切会话后子智能体快照为空，过滤失效又恢复显示）。
	const conclusionIndex = lastAssistantMessageIndex(messages);
	let changed = false;
	const filtered = messages.filter((message, index) => {
		if (index <= latestUserIndex || message.role !== 'assistant') {
			return true;
		}
		if (index === conclusionIndex) {
			return true;
		}
		const normalized = normalizeReplyContent(message.content);
		if (normalized && hiddenReplies.has(normalized)) {
			changed = true;
			return false;
		}
		return true;
	});
	return changed ? filtered : messages as ChatMessage[];
}
