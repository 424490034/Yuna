/**
 * streamInflightSnapshot 测试 — 覆盖切走线程时正文/思考/工具块与计时的快照语义。
 */
import { streamingStore } from '../../../../../../agent-chat/src/utils/streamingStore';
import {
	ensureDraftHasLiveBlocks,
	snapshotInflightStoreIntoDraft,
	type OffThreadStreamDraft,
} from '../../../../../../agent-chat/src/utils/streamInflightSnapshot';
import { createEmptyLiveAgentBlocks } from '../../../../../../agent-chat/src/utils/liveAgentBlocks';

/** 重置全局流式 store，避免用例间互相污染 */
function resetStreamingStore(): void {
	streamingStore.setStreaming('');
	streamingStore.setStreamingThinking('');
	streamingStore.setLiveAssistantBlocks(createEmptyLiveAgentBlocks());
	streamingStore.flush();
}

beforeEach(() => {
	resetStreamingStore();
});

describe('snapshotInflightStoreIntoDraft', () => {
	it('快照进行中线程的正文、思考、工具块与计时', () => {
		streamingStore.setStreaming('已输出正文');
		streamingStore.setStreamingThinking('已输出思考');
		streamingStore.setLiveAssistantBlocks({
			blocks: [{ id: 'b1', type: 'text', text: '正文' }],
		});
		const drafts: Record<string, OffThreadStreamDraft> = {};

		snapshotInflightStoreIntoDraft({
			leavingThreadId: 'thread-1',
			ipcInflightThreadIds: new Set(['thread-1']),
			draftsRef: { current: drafts },
			startedAt: 1000,
			firstTokenAt: 2000,
		});

		expect(drafts['thread-1']).toEqual({
			streaming: '已输出正文',
			streamingThinking: '已输出思考',
			liveAssistantBlocks: { blocks: [{ id: 'b1', type: 'text', text: '正文' }] },
			startedAt: 1000,
			firstTokenAt: 2000,
		});
	});

	it('未在运行路由表中的线程不快照', () => {
		streamingStore.setStreaming('不应写入');
		streamingStore.flush();
		const drafts: Record<string, OffThreadStreamDraft> = {};

		snapshotInflightStoreIntoDraft({
			leavingThreadId: 'thread-1',
			ipcInflightThreadIds: new Set(['thread-2']),
			draftsRef: { current: drafts },
		});

		expect(drafts).toEqual({});
	});

	it('计时缺省时保留既有草稿的计时', () => {
		const drafts: Record<string, OffThreadStreamDraft> = {
			'thread-1': {
				streaming: '',
				streamingThinking: '',
				liveAssistantBlocks: createEmptyLiveAgentBlocks(),
				startedAt: 111,
				firstTokenAt: 222,
			},
		};

		snapshotInflightStoreIntoDraft({
			leavingThreadId: 'thread-1',
			ipcInflightThreadIds: new Set(['thread-1']),
			draftsRef: { current: drafts },
		});

		expect(drafts['thread-1']?.startedAt).toBe(111);
		expect(drafts['thread-1']?.firstTokenAt).toBe(222);
	});
});

describe('ensureDraftHasLiveBlocks', () => {
	it('补齐 live blocks 时保留计时字段', () => {
		const normalized = ensureDraftHasLiveBlocks({
			streaming: '正文',
			streamingThinking: '思考',
			startedAt: 333,
			firstTokenAt: 444,
		});

		expect(normalized.liveAssistantBlocks).toEqual({ blocks: [] });
		expect(normalized.startedAt).toBe(333);
		expect(normalized.firstTokenAt).toBe(444);
	});
});
