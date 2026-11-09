import type { MutableRefObject } from 'react';
import { createEmptyLiveAgentBlocks, type LiveAgentBlocksState } from '../utils/liveAgentBlocks';
import { streamingStore } from '../utils/streamingStore';

/** 离屏线程上累积的流式草稿（正文串 + 思考串 + 结构化 live blocks + 计时） */
export type OffThreadStreamDraft = {
	streaming: string;
	streamingThinking: string;
	liveAssistantBlocks: LiveAgentBlocksState;
	/** 本轮流开始时间（切回时恢复思考计时与实时思考卡片） */
	startedAt?: number | null;
	/** 首个正文字符到达时间（切回时恢复首包耗时） */
	firstTokenAt?: number | null;
};

/**
 * 在切换离开某线程之前，把当前可见的流式缓冲快照到该线程的离屏草稿里。
 * 否则「可见态」内容只存在于 streamingStore，切走后会被 reset 丢掉，只能靠切走后到达的 delta 补不全。
 */
export function snapshotInflightStoreIntoDraft(params: {
	leavingThreadId: string | null;
	/** 多线程并行的 in-flight 路由表：离开线程仍在跑才需要快照可见缓冲 */
	ipcInflightThreadIds: ReadonlySet<string>;
	draftsRef: MutableRefObject<Record<string, OffThreadStreamDraft>>;
	/** 本轮流开始时间（恢复思考计时用；缺省保留既有草稿值） */
	startedAt?: number | null;
	/** 首个正文字符到达时间（恢复首包耗时用；缺省保留既有草稿值） */
	firstTokenAt?: number | null;
}): void {
	const { leavingThreadId, ipcInflightThreadIds, draftsRef } = params;
	if (!leavingThreadId) {
		return;
	}
	if (!ipcInflightThreadIds.has(leavingThreadId)) {
		return;
	}
	streamingStore.flush();
	const existing = draftsRef.current[leavingThreadId];
	draftsRef.current[leavingThreadId] = {
		streaming: streamingStore.getStreaming(),
		streamingThinking: streamingStore.getStreamingThinking(),
		liveAssistantBlocks: structuredClone(streamingStore.getLiveAssistantBlocks()),
		startedAt: params.startedAt ?? existing?.startedAt ?? null,
		firstTokenAt: params.firstTokenAt ?? existing?.firstTokenAt ?? null,
	};
}

/** 将仅有字符串字段的旧草稿补齐 liveAssistantBlocks，便于与快照合并 */
export function ensureDraftHasLiveBlocks(row: Partial<OffThreadStreamDraft> & { streaming: string; streamingThinking: string }): OffThreadStreamDraft {
	if (row.liveAssistantBlocks && Array.isArray(row.liveAssistantBlocks.blocks)) {
		return row as OffThreadStreamDraft;
	}
	return {
		streaming: row.streaming,
		streamingThinking: row.streamingThinking,
		liveAssistantBlocks: createEmptyLiveAgentBlocks(),
		startedAt: row.startedAt ?? null,
		firstTokenAt: row.firstTokenAt ?? null,
	};
}
