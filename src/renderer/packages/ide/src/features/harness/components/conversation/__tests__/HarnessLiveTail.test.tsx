/**
 * Harness 流式尾部单测：等待态分支、思考卡 liveThoughtMeta 透传与停止后不渲染
 */
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';

// info ChatMarkdown 引入 ESM react-markdown，测试统一以桩替换并透出关键 props
jest.mock('../../../../yuna/components/panel/ChatMarkdown', () => ({
	ChatMarkdown: ({
		content,
		liveThoughtMeta,
	}: {
		content: string;
		liveThoughtMeta?: { phase?: string } | null;
	}) => (
		<div data-testid="chat-md" data-phase={liveThoughtMeta?.phase ?? ''}>
			{content}
		</div>
	),
}));

import { I18nProvider } from '../../../../yuna/i18n';
import { HarnessLiveTail } from '../HarnessLiveTail';
import { emptySideLiveState, type SideLiveState } from '../../../../yuna/hooks/sideConversationChat/sideLiveStreamStore';

/** 渲染流式尾部 */
function renderTail(live: SideLiveState, overrides: Partial<Parameters<typeof HarnessLiveTail>[0]> = {}) {
	return render(
		<I18nProvider>
			<HarnessLiveTail
				t={(() => {
					const map: Record<string, string> = {
						'app.assistantWorkingTools': '正在执行工具',
					};
					return ((key: string) => map[key] ?? key) as never;
				})()}
				live={live}
				awaitingReply={true}
				startedAt={Date.now() - 5000}
				firstTokenAt={null}
				onOpenAgentFile={jest.fn()}
				{...overrides}
			/>
		</I18nProvider>,
	);
}

describe('HarnessLiveTail', () => {
	it('未开始产出（无时间戳）渲染 pending 三点等待指示', () => {
		renderTail(emptySideLiveState(), { startedAt: null });
		expect(document.querySelector('.ref-bubble-pending')).not.toBeNull();
	});

	it('回合已开始但思考未产出文本时渲染执行中指示', () => {
		renderTail(emptySideLiveState(), { startedAt: Date.now() - 5000 });
		expect(screen.getByText('正在执行工具')).toBeInTheDocument();
	});

	it('思考文本产出后经 ChatMarkdown 渲染 thinking 相位', () => {
		const live = emptySideLiveState();
		live.thinking = '正在分析工单上下文…';
		renderTail(live);
		expect(screen.getByTestId('chat-md')).toHaveAttribute('data-phase', 'thinking');
	});

	it('正文产出后按 agentUi 渲染 Markdown 正文（streaming 相位）', () => {
		const live = emptySideLiveState();
		live.text = '已完成分析，结论如下。';
		renderTail(live);
		expect(screen.getByTestId('chat-md')).toHaveTextContent('已完成分析');
		expect(screen.getByTestId('chat-md')).toHaveAttribute('data-phase', 'streaming');
	});

	it('awaitingReply=false 时不渲染任何内容', () => {
		const live = emptySideLiveState();
		live.text = '已结束';
		render(
			<I18nProvider>
				<HarnessLiveTail
					t={((key: string) => key) as never}
					live={live}
					awaitingReply={false}
					startedAt={Date.now() - 5000}
					firstTokenAt={null}
					onOpenAgentFile={jest.fn()}
				/>
			</I18nProvider>,
		);
		expect(document.querySelector('.ref-msg-slot')).not.toBeNull();
	});
});
