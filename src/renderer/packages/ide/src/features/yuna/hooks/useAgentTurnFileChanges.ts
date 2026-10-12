import { useCallback, useMemo, useRef } from 'react';
import {
	collectFileChanges,
	segmentAssistantContentUnified,
} from '../utils/agentChatSegments';
import {
	buildAgentTurnFileChanges,
	type AgentTurnFileChanges,
	type AgentTurnGitPack,
} from '../utils/agentTurnFileChanges';
import type { ChatMessage } from '../types/threadTypes';
import type { TFunction } from '../i18n';

/** 分段解析缓存条目：content 变化（流式追加）即视为失效 */
type SegmentCacheEntry = {
	content: string;
	segs: ReturnType<typeof segmentAssistantContentUnified>;
};

/** 缓存上限：超过后淘汰较早的一半，防长会话内存膨胀 */
const SEGMENT_CACHE_MAX = 80;

export type UseAgentTurnFileChangesParams = {
	/** 展示用消息列表（旧→新；含流式中的最后一条 assistant） */
	displayMessages: ChatMessage[];
	/** 仅 agent/team 模式聚合改动（与旧面板口径一致） */
	enabled: boolean;
	t: TFunction;
	/** git 工作区数据包 */
	git: AgentTurnGitPack;
	/** main 进程快照路径（未被轮解析认领时附加到最近存活轮） */
	snapshotPaths: ReadonlySet<string>;
	/** 用户已 dismiss 的文件路径集合 */
	dismissedFiles: ReadonlySet<string>;
};

export type UseAgentTurnFileChangesResult = {
	/** 按轮聚合结果（旧→新） */
	turns: AgentTurnFileChanges[];
	/** 折叠条挂载锚点：每轮最后一条 assistant 消息下标 → 该轮聚合数据 */
	barAnchorByAssistantIndex: Map<number, AgentTurnFileChanges>;
};

/**
 * 按轮聚合文件改动（审阅改动折叠条数据源）。
 * 解析器注入带缓存的分段实现：消息内容未变时直接复用上次分段结果，
 * 避免流式期间每个 token 触发全量重解析。
 */
export function useAgentTurnFileChanges(
	params: UseAgentTurnFileChangesParams
): UseAgentTurnFileChangesResult {
	const { displayMessages, enabled, t, git, snapshotPaths, dismissedFiles } = params;
	const segmentCacheRef = useRef<Map<string, SegmentCacheEntry>>(new Map());

	/** 单条 assistant 消息 → 文件改动（带 content 级缓存） */
	const extract = useCallback(
		(message: ChatMessage) => {
			const key = message.id ?? '';
			const cache = segmentCacheRef.current;
			const hit = key ? cache.get(key) : undefined;
			if (hit && hit.content === message.content) {
				return collectFileChanges(hit.segs);
			}
			const segs = segmentAssistantContentUnified(message.content, { t });
			if (key) {
				cache.set(key, { content: message.content, segs });
				if (cache.size > SEGMENT_CACHE_MAX) {
					for (const staleKey of Array.from(cache.keys()).slice(0, SEGMENT_CACHE_MAX / 2)) {
						cache.delete(staleKey);
					}
				}
			}
			return collectFileChanges(segs);
		},
		[t]
	);

	const turns = useMemo(
		() =>
			enabled
				? buildAgentTurnFileChanges({
						displayMessages,
						extract,
						git,
						snapshotPaths,
						dismissedFiles,
					})
				: [],
		[enabled, displayMessages, extract, git, snapshotPaths, dismissedFiles]
	);

	/** 每轮最后一条 assistant 消息下标（折叠条挂在该消息行之后） */
	const barAnchorByAssistantIndex = useMemo(() => {
		const map = new Map<number, AgentTurnFileChanges>();
		for (const turn of turns) {
			let lastAssistantIndex = -1;
			for (let i = turn.userMessageIndex + 1; i < displayMessages.length; i++) {
				const message = displayMessages[i]!;
				if (message.role === 'user') {
					// info aside 投递消息（后台任务卡片/压缩提示）不终止轮次归属
					if (message.meta?.asyncJob == null && message.meta?.compaction == null) {
						break;
					}
					continue;
				}
				lastAssistantIndex = i;
			}
			if (lastAssistantIndex >= 0) {
				map.set(lastAssistantIndex, turn);
			}
		}
		return map;
	}, [turns, displayMessages]);

	return { turns, barAnchorByAssistantIndex };
}
