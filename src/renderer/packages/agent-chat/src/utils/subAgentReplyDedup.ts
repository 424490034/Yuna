import type { AgentSessionSnapshotAgent } from '../types/agentSessionTypes';
import { isAsideChatMessage, type ChatMessage } from '../types/threadTypes';

/** 统一换行并去除首尾空白（去重比对用的归一化形态） */
function normalizeReplyContent(content: string): string {
	return content.replace(/\r\n?/g, '\n').trim();
}

/** 取子 Agent 最近一条有内容的 assistant 回复（空内容尾消息不算回复；可按需回落快照全文） */
function latestAssistantReply(agent: AgentSessionSnapshotAgent, useFullContentFallback = false): string | null {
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
	// info 历史会话可能只保留最近回复全文，消息数组为空时按全文兜底，保证历史渲染与新会话一致
	if (useFullContentFallback) {
		const fallback = normalizeReplyContent(agent.lastAssistantFullContent ?? '');
		if (fallback) {
			return fallback;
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

/** 空白折叠：换行与连续空白归一为单个空格（复述判定比对用） */
function collapseWhitespace(value: string): string {
	return value.replace(/\s+/g, ' ').trim();
}

/** 子代理复述包装语（保守匹配：仅明确的转述/派发完成措辞，避免误伤实质结论） */
const SUB_AGENT_WRAPPER_PATTERN =
	/子代理\s*[（(][^）)]{0,40}[）)]\s*(?:已)?\s*(?:派发|启动)?\s*(?:并)?\s*(?:完成|结束|返回)?|子代理\s*(?:已)?\s*(?:派发|启动)?\s*(?:并)?\s*(?:完成|结束)|子代理\s*(?:的)?\s*(?:原样)?\s*(?:回复|结果|输出|返回)|子任务\s*(?:的)?\s*(?:原样)?\s*(?:回复|结果|输出|返回)|其?\s*(?:回复|结果|输出)\s*原样\s*(?:带回|返回|转述)|原样\s*(?:回复|带回|返回|转述)|以下(?:是|为)?\s*(?:子代理|子任务)\s*(?:的)?\s*(?:回复|结果|输出)|(?:回复|结果|输出)\s*如下\s*[:：]?/g;

/** 复述残留噪声：标点/引号/代码围栏/列表符等不承载语义的字符 */
const RESTATEMENT_NOISE_PATTERN = /[\s`>#*_~\-–—:：;；,，.。!！?？"'“”‘’()（）[\]【】{}<>《》/\\|=+…·]/g;

/** 复述判定残留上限：去掉子代理回复与包装语后剩余字符少于此值才视为纯复述 */
const SUB_AGENT_RESTATEMENT_MAX_RESIDUAL = 20;

/** 收集可参与复述折叠的子 Agent 回复（失败/中止不参与，异常说明必须可见） */
export function collectCompletedSubAgentReplies(
	agentsById: Record<string, AgentSessionSnapshotAgent> | null | undefined
): string[] {
	const replies: string[] = [];
	for (const agent of Object.values(agentsById ?? {})) {
		// info 失败与中止是独立生命周期事实，父级复述的异常说明必须保持可见
		if (agent.status === 'failed' || agent.status === 'stopped') {
			continue;
		}
		// info 历史会话消息数组可能为空，回落最近回复全文保持一致判定
		const reply = latestAssistantReply(agent, true);
		if (reply) {
			replies.push(reply);
		}
	}
	return replies;
}

/**
 * 判定父级 assistant 文本是否主要在复述子 Agent 回复。
 * 正文归一化后去掉命中的子代理回复与包装语，剩余仅标点/短语气词时视为纯复述；
 * 必须命中至少一条子代理回复，避免把「子代理失败说明」等独立事实误折叠。
 */
export function isSubAgentReplyRestatement(content: string, replies: readonly string[]): boolean {
	const collapsedContent = collapseWhitespace(normalizeReplyContent(content));
	if (!collapsedContent || replies.length === 0) {
		return false;
	}
	// info 逐条剥离命中的子代理回复，剩余文本用于判断是否含实质结论
	let residual = collapsedContent;
	let matchedReply = false;
	for (const reply of replies) {
		const collapsedReply = collapseWhitespace(normalizeReplyContent(reply));
		if (!collapsedReply || !residual.includes(collapsedReply)) {
			continue;
		}
		matchedReply = true;
		residual = residual.split(collapsedReply).join(' ');
	}
	if (!matchedReply) {
		return false;
	}
	// info 包装语与标点不承载结论语义，剥离后残留很少即视为纯复述
	residual = residual.replace(SUB_AGENT_WRAPPER_PATTERN, ' ').replace(RESTATEMENT_NOISE_PATTERN, '');
	return residual.length < SUB_AGENT_RESTATEMENT_MAX_RESIDUAL;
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
