import type { AgentLifecycleStatus, AgentSessionSnapshotAgent } from '../types/agentSessionTypes';
import { isAsideChatMessage, type ChatMessage } from '../types/threadTypes';
import type { TFunction } from '../i18n';
import {
	parseAgentAssistantPayload,
	parseAgentAssistantPayloadRepaired,
} from './agentStructuredMessage';

/** 落库消息 id 中的时间戳片段（msg-<时间戳>-<角色>-<随机>） */
const MESSAGE_ID_TIMESTAMP = /^msg-(\d{10,})-/;

/**
 * 从落库消息 id 还原消息发生时间（毫秒）；非落库消息（乐观消息 / 旧格式 id）返回 null。
 * 子 Agent 卡片无真实锚点时按此时间就近挂载，避免全部回落到最新轮。
 */
export function parseChatMessageTimestamp(id: string | undefined): number | null {
	if (!id) {
		return null;
	}
	const matched = MESSAGE_ID_TIMESTAMP.exec(id);
	if (!matched) {
		return null;
	}
	const value = Number(matched[1]);
	return Number.isFinite(value) ? value : null;
}

/**
 * 子 Agent 卡片锚点表：TaskCreate 工具调用 id → 挂载的 assistant 消息下标。
 * 两类来源：
 * 1) assistant 结构化消息内的 TaskCreate 工具块（正常轮，卡片挂在创建它的那条消息前）；
 * 2) 压缩摘要消息 meta 携带的锚点（原消息已被压缩丢弃，挂到压缩点之后的首条 assistant 消息前）。
 */
export function buildSubAgentAnchorIndexByToolCallId(
	messages: readonly ChatMessage[]
): Map<string, number> {
	const map = new Map<string, number>();
	// 压缩摘要消息沉淀的锚点：等待其后首条 assistant 消息确定挂载点
	let pendingAnchors: string[] = [];
	for (let i = 0; i < messages.length; i++) {
		const message = messages[i]!;
		if (message.role === 'user') {
			const anchored = message.meta?.compaction?.anchoredTaskCallIds;
			if (anchored && anchored.length > 0) {
				pendingAnchors = [...pendingAnchors, ...anchored];
			}
			continue;
		}
		if (pendingAnchors.length > 0) {
			for (const id of pendingAnchors) {
				if (!map.has(id)) {
					map.set(id, i);
				}
			}
			pendingAnchors = [];
		}
		if (!message.content.includes('TaskCreate')) {
			continue;
		}
		// 修复性解析兜底：历史脏数据（合法包络 + 尾部裸文本）同样可提取锚点
		const parsed =
			parseAgentAssistantPayload(message.content) ??
			parseAgentAssistantPayloadRepaired(message.content);
		if (!parsed) {
			continue;
		}
		for (const part of parsed.parts) {
			if (part.type === 'tool' && part.name === 'TaskCreate' && part.toolUseId) {
				map.set(part.toolUseId, i);
			}
		}
	}
	return map;
}

/** assistant 消息下标与其发生时间的对应（供无锚点卡片就近挂载） */
export type AssistantMessageTimeEntry = { index: number; at: number };

/** 提取可解析时间的 assistant 消息下标表（按消息顺序升序） */
export function collectAssistantMessageTimes(messages: readonly ChatMessage[]): AssistantMessageTimeEntry[] {
	const entries: AssistantMessageTimeEntry[] = [];
	for (let i = 0; i < messages.length; i++) {
		const message = messages[i]!;
		if (message.role !== 'assistant') {
			continue;
		}
		const at = parseChatMessageTimestamp(message.id);
		if (at !== null) {
			entries.push({ index: i, at });
		}
	}
	return entries;
}

/**
 * 无真实锚点时的就近挂载点：时间上最接近 startedAt 的 assistant 消息下标。
 * 无任何可解析时间的 assistant 消息时返回 undefined，调用方回落「最新轮」兜底。
 */
export function findNearestAssistantIndex(
	startedAt: number,
	assistantTimes: readonly AssistantMessageTimeEntry[]
): number | undefined {
	let nearestIndex: number | undefined;
	let nearestDelta = Infinity;
	for (const entry of assistantTimes) {
		const delta = Math.abs(entry.at - startedAt);
		if (delta < nearestDelta) {
			nearestDelta = delta;
			nearestIndex = entry.index;
		}
	}
	return nearestIndex;
}

/**
 * 收集压缩点下标（消息中带 compaction meta 的那条）。
 * 上下文压缩会整条丢弃早期 assistant 消息，TaskCreate 锚点随之失效；
 * 该下标供无锚点卡片回退挂载，使卡片停在压缩点附近而不是漂到最新轮。
 */
export function collectCompactionAnchorIndices(messages: readonly ChatMessage[]): number[] {
	const indices: number[] = [];
	for (let i = 0; i < messages.length; i += 1) {
		if (messages[i]?.meta?.compaction) {
			indices.push(i);
		}
	}
	return indices;
}

/**
 * 压缩点回退挂载：取「时间早于等于 startedAt 的最后一个压缩点」之后的首条 assistant 消息下标。
 * 该压缩点之后的 assistant 消息全部早于任务开始时间时，取其中最早的一条。
 * 无可用挂载点时返回 undefined，调用方继续回落「最新轮」兜底。
 */
export function findCompactionFallbackIndex(
	startedAt: number,
	messages: readonly ChatMessage[],
	assistantTimes: readonly AssistantMessageTimeEntry[],
	compactionIndices: readonly number[]
): number | undefined {
	// info 定位「任务开始前最近一次压缩点」：压缩点之后的消息才可能是该任务的原始挂载位置
	const beforeCompaction = compactionIndices.filter((index) => {
		const at = parseChatMessageTimestamp(messages[index]?.id);
		return at !== null && at <= startedAt;
	});
	const boundary = beforeCompaction.length > 0 ? beforeCompaction[beforeCompaction.length - 1]! : undefined;
	const candidates = assistantTimes.filter((entry) => {
		if (boundary === undefined) {
			return true;
		}
		return entry.index > boundary;
	});
	if (candidates.length === 0) {
		return undefined;
	}
	// info 优先取压缩点后最早的一条（最贴近原始挂载轮）；其上界取任务开始时间，避免挂到未来轮次
	const notAfterStart = candidates.filter((entry) => entry.at <= startedAt);
	if (notAfterStart.length > 0) {
		return notAfterStart[0]!.index;
	}
	return candidates[0]!.index;
}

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
