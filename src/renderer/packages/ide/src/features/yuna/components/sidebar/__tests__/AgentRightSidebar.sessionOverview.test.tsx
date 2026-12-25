/**
 * AgentRightSidebar 会话总览分支用例：展开挂载、收起卸载、上下文数据透传与跳转回调。
 */

import { fireEvent, render, screen } from '@testing-library/react';

jest.mock('../../../../../../../agent-chat/src/components/shell/appShellContexts', () => ({
	useAppShellChromeCore: () => ({ t: (key: string) => key, shell: undefined }),
	useAppShellSettings: () => ({ modelPickerItems: [] }),
}));

jest.mock('../../../../../../../agent-chat/src/extensions/usePluginSlotRegistrations', () => ({
	usePluginSlotRegistrations: () => [],
}));

jest.mock('../../../../../../../agent-chat/src/extensions/PluginSlotOutlet', () => ({
	PluginSlotOutlet: () => null,
}));

jest.mock('../../../../../../../agent-chat/src/components/panel/ChatMarkdown', () => ({
	ChatMarkdown: () => null,
}));

jest.mock('../../../../../../../agent-chat/src/components/sidebar/AgentFilePreviewPanel', () => ({
	AgentFilePreviewPanel: () => null,
}));
jest.mock('../../../../../../../agent-chat/src/components/sidebar/AgentAiChangesPanel', () => ({
	AgentAiChangesPanel: () => null,
}));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentSessionPanel', () => ({
	AgentSessionPanel: () => null,
}));
jest.mock('../../../../../../../agent-chat/src/components/asyncJobs/AsyncJobsPanel', () => ({
	AsyncJobsPanel: () => null,
}));
jest.mock('../../../../../../../agent-chat/src/components/sidebar/EditorLeftSidebar', () => ({
	EditorLeftSidebarGitPane: () => null,
}));
jest.mock('../../../../../../../agent-chat/src/components/common/VoidSelect', () => ({
	VoidSelect: () => null,
}));

jest.mock('../../../../../../../agent-chat/src/components/panel/AgentSessionOverviewPanel', () => ({
	AgentSessionOverviewPanel: ({
		threadId,
		modelLabel,
		contextMeter,
		onClose,
		onOpenAgentsView,
	}: {
		threadId: string | null;
		modelLabel: string | null;
		contextMeter: { maxTokens: number } | null;
		onClose: () => void;
		onOpenAgentsView: () => void;
	}) => (
		<div
			data-testid="session-overview"
			data-thread={threadId ?? ''}
			data-model={modelLabel ?? ''}
			data-max={contextMeter?.maxTokens ?? ''}
		>
			<button type="button" onClick={onClose}>
				close-overview
			</button>
			<button type="button" onClick={onOpenAgentsView}>
				open-agents
			</button>
		</div>
	),
}));

import { AgentRightSidebar, type AgentRightSidebarProps } from '../../../../../../../agent-chat/src/components/sidebar/AgentRightSidebar';

/** 最小必填 props（仅 session 分支消费的字段生效） */
function buildProps(overrides: Partial<AgentRightSidebarProps> = {}): AgentRightSidebarProps {
	return {
		open: true,
		view: 'session',
		hasAgentPlanSidebarContent: false,
		closeSidebar: jest.fn(),
		openView: jest.fn(),
		workspaceRoot: '/workspace-a',
		currentThreadId: 'thread-1',
		sessionModelLabel: 'DeepSeek V4',
		sessionContextMeter: {
			maxTokens: 160000,
			usedEstimate: { tokens: 50000, confidence: 'high' },
			windowTokens: 200000,
			isDefaultMax: false,
		},
		...overrides,
	} as unknown as AgentRightSidebarProps;
}

describe('AgentRightSidebar session 会话总览面板', () => {
	it('展开时渲染面板并透传线程、模型与上下文计量', () => {
		render(<AgentRightSidebar {...buildProps()} />);
		const panel = screen.getByTestId('session-overview');
		expect(panel.getAttribute('data-thread')).toBe('thread-1');
		expect(panel.getAttribute('data-model')).toBe('DeepSeek V4');
		expect(panel.getAttribute('data-max')).toBe('160000');
	});

	it('收起时不渲染会话总览面板', () => {
		render(<AgentRightSidebar {...buildProps({ open: false })} />);
		expect(screen.queryByTestId('session-overview')).toBeNull();
	});

	it('关闭与跳转子智能体回调透传', () => {
		const closeSidebar = jest.fn();
		const openView = jest.fn();
		render(<AgentRightSidebar {...buildProps({ closeSidebar, openView })} />);
		fireEvent.click(screen.getByRole('button', { name: 'close-overview' }));
		expect(closeSidebar).toHaveBeenCalledTimes(1);
		fireEvent.click(screen.getByRole('button', { name: 'open-agents' }));
		expect(openView).toHaveBeenCalledWith('agents');
	});
});
