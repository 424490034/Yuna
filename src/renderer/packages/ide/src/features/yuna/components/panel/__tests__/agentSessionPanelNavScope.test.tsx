// info AgentSessionPanel 导航作用域测试：只显示同组 agent、补入选中项、单元素不渲染切换列表
import { render } from '@testing-library/react';
import { AgentSessionPanel } from '../../../../../../../agent-chat/src/components/panel/AgentSessionPanel';
import { createTranslate } from '../../../../../../../agent-chat/src/i18n';
import type { AgentSessionState } from '../../../../../../../agent-chat/src/hooks/useAgentSession';
import type { AgentSessionSnapshotAgent } from '../../../../../../../agent-chat/src/types/agentSessionTypes';

jest.mock('../../../../../../../agent-chat/src/components/panel/ChatMarkdown', () => ({ ChatMarkdown: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentStructuredResultCard', () => ({ AgentStructuredResultCard: () => null }));

/** 构造带助手回复的子会话条目（满足 hasSubAgentContent） */
function makeAgent(id: string, title: string, startedAt: number): AgentSessionSnapshotAgent {
	return {
		id,
		parentAgentId: null,
		parentToolCallId: '',
		title,
		runProfile: 'full',
		background: false,
		status: 'completed',
		lastOutputSummary: '',
		lastInputSummary: '',
		lastResultSummary: '',
		transcriptPath: null,
		startedAt,
		updatedAt: startedAt + 1,
		closedAt: null,
		contextMode: 'none',
		contextTurns: null,
		childAgentIds: [],
		lastError: null,
		messages: [{ role: 'assistant', content: `${title} 已完成` }],
	};
}

/** 构造会话状态（a/b/c 三个子任务） */
function makeSession(selectedAgentId: string | null, navScopeAgentIds: string[] | null): AgentSessionState {
	return {
		agentsById: {
			a: makeAgent('a', '任务A', 1),
			b: makeAgent('b', '任务B', 2),
			c: makeAgent('c', '任务C', 3),
		},
		selectedAgentId,
		selectionPinned: selectedAgentId !== null,
		pendingUserInput: null,
		navScopeAgentIds,
	};
}

/** 渲染面板并返回容器 */
function renderPanel(session: AgentSessionState) {
	return render(
		<AgentSessionPanel
			t={createTranslate('zh-CN')}
			session={session}
			threadId="t1"
			onClose={() => undefined}
			onSelectAgent={() => undefined}
		/>
	);
}

/** 提取切换列表中的行标题 */
function rowTitles(container: HTMLElement): string[] {
	return Array.from(container.querySelectorAll('.ref-agent-session-agent-row-title')).map(
		(node) => node.textContent ?? ''
	);
}

describe('AgentSessionPanel 导航作用域', () => {
	it('作用域生效时只显示同组 agent', () => {
		const { container } = renderPanel(makeSession('a', ['a', 'b']));
		expect(rowTitles(container)).toEqual(['任务A', '任务B']);
	});

	it('选中项不在作用域内时补入切换列表', () => {
		const { container } = renderPanel(makeSession('a', ['b', 'c']));
		expect(rowTitles(container)).toEqual(['任务B', '任务C', '任务A']);
	});

	it('作用域为单元素时不渲染切换列表', () => {
		const { container } = renderPanel(makeSession('a', ['a']));
		expect(container.querySelector('.ref-agent-session-agent-list')).toBeNull();
		expect(container.querySelectorAll('.ref-agent-session-agent-row')).toHaveLength(0);
	});
});
