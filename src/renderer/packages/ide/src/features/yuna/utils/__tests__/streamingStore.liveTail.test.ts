/**
 * streamingStore live 尾部订阅测试：
 * 1. 等待态期间正文 delta 不触发活跃布尔订阅者重渲染；
 * 2. 活跃布尔从 false → true 只翻转一次；
 * 3. 实时 TODO 仅在内容变化时返回新数组引用。
 */
import { act, renderHook } from '@testing-library/react';
import {
	streamingStore,
	useLiveAssistantActive,
	useLiveAssistantTodos,
} from '../../../../../../agent-chat/src/utils/streamingStore';
import { createEmptyLiveAgentBlocks, type LiveToolBlock } from '../../../../../../agent-chat/src/utils/liveAgentBlocks';

/** 重置全局流式 store，避免用例间污染 */
function resetStreamingStore(): void {
	streamingStore.setStreaming('');
	streamingStore.setStreamingThinking('');
	streamingStore.setStreamingToolPreview(null);
	streamingStore.setLiveAssistantBlocks(createEmptyLiveAgentBlocks());
	streamingStore.flush();
}

beforeEach(() => {
	resetStreamingStore();
});

describe('useLiveAssistantActive', () => {
	it('等待态期间 delta 不触发订阅者重渲染', () => {
		const rendered = { count: 0 };
		const { result } = renderHook(() => {
			rendered.count += 1;
			return useLiveAssistantActive(true);
		});
		expect(result.current).toBe(true);
		const baseCount = rendered.count;

		act(() => {
			streamingStore.setStreaming('第一段');
			streamingStore.flush();
		});
		act(() => {
			streamingStore.setStreaming((prev) => `${prev}第二段`);
			streamingStore.flush();
		});

		expect(result.current).toBe(true);
		expect(rendered.count).toBe(baseCount);
	});

	it('无内容且非等待为 false，收到内容后翻转 true', () => {
		const { result } = renderHook(() => useLiveAssistantActive(false));
		expect(result.current).toBe(false);

		act(() => {
			streamingStore.setStreaming('内容');
			streamingStore.flush();
		});
		expect(result.current).toBe(true);
	});
});

describe('useLiveAssistantTodos', () => {
	it('正文变化不影响 TODO 引用，仅 TODO 内容变化才更新', () => {
		const todoBlock: LiveToolBlock = {
			id: 'tool-1',
			type: 'tool',
			toolUseId: '',
			streamIndex: 0,
			name: 'TodoWrite',
			partialJson: '',
			argsJson: JSON.stringify({ todos: [{ content: '任务 A', status: 'in_progress' }] }),
			phase: 'done',
			success: true,
		};
		const { result } = renderHook(() => useLiveAssistantTodos());
		expect(result.current).toHaveLength(0);

		act(() => {
			streamingStore.setLiveAssistantBlocks({ blocks: [todoBlock] });
			streamingStore.flush();
		});
		expect(result.current).toHaveLength(1);
		const firstTodos = result.current;

		act(() => {
			streamingStore.setStreaming('无关正文');
			streamingStore.flush();
		});
		// info 正文变化不改变 TODO 签名，引用保持稳定
		expect(result.current).toBe(firstTodos);
	});
});
