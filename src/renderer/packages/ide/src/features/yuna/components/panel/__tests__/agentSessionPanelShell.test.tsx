// info 子代理面板外壳测试：单行标题栏承载标题/状态/关闭，消息流复用 ChatMarkdown 渲染
import { render } from '@testing-library/react';
import { AgentSessionPanel } from '../../../../../../../agent-chat/src/components/panel/AgentSessionPanel';
import { createTranslate } from '../../../../../../../agent-chat/src/i18n';
import type { AgentSessionState } from '../../../../../../../agent-chat/src/hooks/useAgentSession';
import type { AgentSessionSnapshotAgent } from '../../../../../../../agent-chat/src/types/agentSessionTypes';

jest.mock('../../../../../../../agent-chat/src/components/panel/ChatMarkdown', () => ({
	ChatMarkdown: ({ content }: { content: string }) => <div data-testid="chat-markdown">{content}</div>,
}));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentStructuredResultCard', () => ({ AgentStructuredResultCard: () => null }));

/** 构造子任务条目（带一轮用户消息与助手回复） */
function makeAgent(id: string, title: string): AgentSessionSnapshotAgent {
	return {
		id,
		parentAgentId: null,
		parentToolCallId: '',
		title,
		runProfile: 'full',
		background: true,
		status: 'completed',
		lastOutputSummary: '',
		lastInputSummary: '',
		lastResultSummary: '',
		transcriptPath: null,
		startedAt: 1,
		updatedAt: 2,
		closedAt: 2,
		contextMode: 'none',
		contextTurns: null,
		childAgentIds: [],
		lastError: null,
		messages: [
			{ role: 'user', content: '请追查调用链' },
			{ role: 'assistant', content: '结论：走 BFF → Feign → MySQL' },
		],
	};
}

/** 构造会话状态 */
function makeSession(): AgentSessionState {
	return {
		agentsById: { a: makeAgent('a', '调用链追查') },
		selectedAgentId: 'a',
		selectionPinned: true,
		pendingUserInput: null,
		navScopeAgentIds: null,
	};
}

describe('AgentSessionPanel 外壳布局', () => {
	it('标题栏常驻，标题与关闭按钮同排出现', () => {
		const { container } = render(
			<AgentSessionPanel t={createTranslate('zh-CN')} session={makeSession()} threadId="t1" onClose={() => undefined} />
		);
		expect(container.querySelector('.ref-agent-session-panel-head')).not.toBeNull();
		expect(container.querySelector('.ref-agent-session-panel-title')?.textContent).toBe('调用链追查');
		expect(container.querySelector('.ref-agent-session-panel-close')).not.toBeNull();
	});

	it('用户消息与助手回复都走主对话渲染路径', () => {
		const { container } = render(
			<AgentSessionPanel t={createTranslate('zh-CN')} session={makeSession()} threadId="t1" onClose={() => undefined} />
		);
		expect(container.querySelector('.ref-agent-session-user-msg')?.textContent).toBe('请追查调用链');
		const markdown = Array.from(container.querySelectorAll('[data-testid="chat-markdown"]')).map(
			(node) => node.textContent
		);
		expect(markdown).toContain('结论：走 BFF → Feign → MySQL');
	});

	it('单子任务时不渲染切换 chips', () => {
		const { container } = render(
			<AgentSessionPanel t={createTranslate('zh-CN')} session={makeSession()} threadId="t1" onClose={() => undefined} />
		);
		expect(container.querySelector('.ref-agent-session-agent-list')).toBeNull();
	});
});
