/**
 * live assistant 尾部隔离测试：
 * 1. 流式 delta 只驱动尾部自身重渲染，历史兄弟行不重建；
 * 2. 尾部 memo 在 props 未变时跳过重渲染。
 */
import { act, render, screen } from '@testing-library/react';
import { memo, createRef } from 'react';
import {
	LiveAssistantTail,
	type LiveAssistantTailProps,
} from '../../../../../../../agent-chat/src/components/panel/LiveAssistantTail';
import { streamingStore } from '../../../../../../../agent-chat/src/utils/streamingStore';
import { createEmptyLiveAgentBlocks } from '../../../../../../../agent-chat/src/utils/liveAgentBlocks';

// info ChatMarkdown 替换为轻量渲染器：只暴露正文，便于断言流式内容落地
const mockChatMarkdown = jest.fn(({ content }: { content: string }) => (
	<span data-testid="live-content">{content}</span>
));
jest.mock('../../../../../../../agent-chat/src/components/panel/ChatMarkdown', () => ({
	ChatMarkdown: (props: { content: string }) => mockChatMarkdown(props),
}));
// info 协议判定不参与本用例：纯文本一律按普通 markdown 渲染
jest.mock('../../../../../../../agent-chat/src/utils/agentChatSegments', () => ({
	assistantMessageUsesAgentToolProtocol: () => false,
}));

/** 构造底部 live 尾部必填 props */
function buildTailProps(): LiveAssistantTailProps {
	return {
		variant: 'assistant',
		t: (key: string) => key,
		threadId: 'thread-test',
		composerMode: 'ask',
		awaitingReply: true,
		awaitingAsyncWork: false,
		hasActiveSubAgent: false,
		workspace: null,
		activeTurnFocusFillPx: 0,
		revertedFiles: new Set<string>(),
		revertedChangeKeys: new Set<string>(),
		streamStartedAtRef: createRef<number>(),
		firstTokenAtRef: createRef<number>(),
		onOpenAgentConversationFile: () => undefined,
		onRunCommand: () => undefined,
		onPreflightLayoutChange: () => undefined,
		shouldInstantTogglePreflight: () => false,
	};
}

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
	mockChatMarkdown.mockClear();
});

describe('LiveAssistantTail 隔离性', () => {
	it('流式 delta 只更新尾部，历史兄弟行不重渲染', () => {
		let historyRenders = 0;
		// info 历史行探针：仅统计自身渲染次数
		const HistoryProbe = memo(function HistoryProbe() {
			historyRenders += 1;
			return <div data-testid="history-row">history</div>;
		});
		const tailProps = buildTailProps();
		const Harness = () => (
			<div>
				<HistoryProbe />
				<LiveAssistantTail {...tailProps} />
			</div>
		);

		render(<Harness />);
		expect(historyRenders).toBe(1);
		expect(screen.queryByTestId('live-content')).toBeNull();

		act(() => {
			streamingStore.setStreaming('第一段');
			streamingStore.flush();
		});
		expect(screen.getByTestId('live-content').textContent).toBe('第一段');
		expect(historyRenders).toBe(1);

		act(() => {
			streamingStore.setStreaming((prev) => `${prev}第二段`);
			streamingStore.flush();
		});
		expect(screen.getByTestId('live-content').textContent).toBe('第一段第二段');
		// info 两次 delta 均未触发历史行重渲染
		expect(historyRenders).toBe(1);
	});

	it('props 未变化时尾部 memo 跳过重渲染', () => {
		streamingStore.setStreaming('已有内容');
		streamingStore.flush();
		const tailProps = buildTailProps();
		const { rerender } = render(<LiveAssistantTail {...tailProps} />);
		const callsAfterMount = mockChatMarkdown.mock.calls.length;
		expect(callsAfterMount).toBeGreaterThan(0);

		rerender(<LiveAssistantTail {...tailProps} />);
		expect(mockChatMarkdown.mock.calls.length).toBe(callsAfterMount);
	});
});
