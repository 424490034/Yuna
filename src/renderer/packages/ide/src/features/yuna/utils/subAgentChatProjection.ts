import type { AgentLifecycleStatus, AgentSessionSnapshotAgent } from '../types/agentSessionTypes';
import { isAsideChatMessage, type ChatMessage } from '../types/threadTypes';
import type { TFunction } from '../i18n';

function normalizeReplyContent(content: string): string {
	return content.replace(/\r\n?/g, '\n').trim();
}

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

function lastUserMessageIndex(messages: readonly ChatMessage[]): number {
	for (let i = messages.length - 1; i >= 0; i--) {
		const message = messages[i];
		// info aside 投递消息不是真实用户消息，去重边界须落在真实用户消息上
		if (message && message.role === 'user' && !isAsideChatMessage(message)) {
			return i;
		}
	}
	return -1;
}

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
		const reply = latestAssistantReply(agent);
		if (reply) {
			hiddenReplies.add(reply);
		}
	}
	if (hiddenReplies.size === 0) {
		return messages as ChatMessage[];
	}
	const latestUserIndex = lastUserMessageIndex(messages);
	let changed = false;
	const filtered = messages.filter((message, index) => {
		if (index <= latestUserIndex || message.role !== 'assistant') {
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

export function subAgentCardBodyLabel(t: TFunction, status: AgentLifecycleStatus): string {
	switch (status) {
		case 'running':
			return t('agent.session.card.running');
		case 'waiting_input':
			return t('agent.session.card.waiting');
		case 'completed':
			return t('agent.session.card.completed');
		case 'failed':
			return t('agent.session.card.failed');
		case 'stopped':
			return t('agent.session.card.stopped');
		case 'closed':
			return t('agent.session.card.closed');
		default:
			return t('agent.session.card.default');
	}
}

/**
 * 判定快照 agent 条目是否承载真实子任务内容。
 * 本项目主循环会话登记 id=threadId 的宿主条目（无 messages/live/存档/轨迹），
 * 该条目并非子 Agent；卡片投影、抽屉、活动判定必须将其视为空态
 * （主循环不产生子 Agent，侧栏显示空态引导）。
 */
export function hasSubAgentContent(agent: AgentSessionSnapshotAgent): boolean {
	return (
		agent.messages.length > 0 ||
		Boolean(agent.liveThinking?.trim()) ||
		Boolean(agent.liveOutput?.trim()) ||
		Boolean(agent.liveAssistantContent?.trim()) ||
		Boolean(agent.lastAssistantFullContent?.trim()) ||
		Boolean(agent.transcriptPath)
	);
}
