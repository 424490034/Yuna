import { fireEvent, render, screen, within } from '@testing-library/react';
import type { DshSessionEvent } from '../../../vendor/shared/ide/dshSessionEventTypes';
import type { AgentSessionState } from '../../../hooks/useAgentSession';
import type { AgentLifecycleStatus, AgentSessionSnapshotAgent } from '../../../types/agentSessionTypes';
import type { ComposerContextMeterState } from '../ComposerGitBranchRow';

/** 可变的事件 mock（各用例按需替换） */
const mockTimeline: { events: DshSessionEvent[] } = { events: [] };
/** 可变的后台任务 mock */
const mockJobsState: {
	jobs: { id: string; label: string; status: 'running' | 'completed' | 'failed' | 'cancelled' }[];
	loading: boolean;
	error: string | null;
} = { jobs: [], loading: false, error: null };
/** 可变的插件分区注册 mock */
const mockPluginSections: {
	entryId?: string;
	order?: number;
	pluginId: string;
	slotId: string;
	meta: { title?: string };
}[] = [];

jest.mock('../../../hooks/useDshSessionContextTimeline', () => ({
	useDshSessionContextTimeline: () => ({ loading: false, error: null, events: mockTimeline.events }),
}));

jest.mock('../../../hooks/useAsyncJobs', () => ({
	useAsyncJobs: () => mockJobsState,
}));

jest.mock('../../../extensions/usePluginSlotRegistrations', () => ({
	usePluginSlotRegistrations: () => mockPluginSections,
}));

jest.mock('../../../extensions/PluginSlotOutlet', () => ({
	PluginSlotOutlet: ({ slotId, only }: { slotId: string; only?: string }) => (
		<div data-testid="plugin-slot" data-slot={slotId} data-only={only} />
	),
}));

import { AgentSessionOverviewPanel, type AgentSessionOverviewPanelProps } from '../AgentSessionOverviewPanel';

/** 翻译桩：普通 key 原样返回，百分比按真实插值口径拼接 */
const t: AgentSessionOverviewPanelProps['t'] = (key, params) => {
	if (key === 'agent.sessionOverview.context.percent') {
		return `${String(params?.percent ?? '')}%`;
	}
	return key;
};

/** 构造当前线程的上下文计量状态 */
function meter(): ComposerContextMeterState {
	return {
		maxTokens: 160000,
		usedEstimate: { tokens: 50000, confidence: 'high' },
		windowTokens: 200000,
		isDefaultMax: false,
	};
}

/** 构造含两轮用量与压缩的事件序列 */
function timelineEvents(): DshSessionEvent[] {
	/** 构造已结算助手消息 */
	const assistant = (
		seq: number,
		turn: number,
		step: number,
		usage: Record<string, number>,
	): DshSessionEvent => ({
		type: 'assistant/message',
		seq,
		time: seq,
		data: {
			turn,
			step,
			message: { id: `m${seq}`, role: 'assistant', content: [], source: { kind: 'model', provider: 'p', model: 'm' } },
			usage,
		},
	});
	return [
		{ type: 'step/start', seq: 0, time: 500, data: { turn: 1, step: 0 } },
		assistant(1, 1, 0, { inputTokens: 100, outputTokens: 10 }),
		{ type: 'step/start', seq: 2, time: 600, data: { turn: 1, step: 1 } },
		assistant(3, 1, 1, { inputTokens: 150, outputTokens: 10, cacheReadTokens: 50 }),
		assistant(4, 2, 0, { inputTokens: 210, outputTokens: 10 }),
		{ type: 'compaction/end', seq: 5, time: 700, data: { compactionId: 'c1', turn: 2 } },
		assistant(6, 2, 1, { inputTokens: 60, outputTokens: 10 }),
	];
}

/** 构造一个一级子智能体快照 */
function makeAgent(
	id: string,
	title: string,
	status: AgentLifecycleStatus,
	updatedAt: number,
): AgentSessionSnapshotAgent {
	return {
		id,
		parentAgentId: null,
		parentToolCallId: '',
		title,
		runProfile: 'explore',
		background: false,
		status,
		lastOutputSummary: '',
		lastInputSummary: '',
		lastResultSummary: '',
		transcriptPath: null,
		startedAt: 10000,
		updatedAt,
		closedAt: null,
		contextMode: 'none',
		contextTurns: null,
		childAgentIds: [],
		lastError: null,
		messages: [],
	};
}

/** 构造含两个一级子智能体的运行态 */
function agentSession(): AgentSessionState {
	return {
		selectedAgentId: null,
		selectionPinned: false,
		pendingUserInput: null,
		navScopeAgentIds: null,
		agentsById: {
			a1: makeAgent('a1', 'Reviewer', 'running', 18000),
			a2: makeAgent('a2', 'Indexer', 'completed', 12000),
		},
	};
}

/** 构造渲染 props */
function buildProps(overrides: Partial<AgentSessionOverviewPanelProps> = {}): AgentSessionOverviewPanelProps {
	return {
		t: t as AgentSessionOverviewPanelProps['t'],
		threadId: 'thread-1',
		workspaceRoot: '/repo',
		modelLabel: 'DeepSeek V4',
		contextMeter: meter(),
		agentSession: null,
		onSelectAgent: jest.fn(),
		onOpenAgentsView: jest.fn(),
		onOpenJobsView: jest.fn(),
		onClose: jest.fn(),
		...overrides,
	};
}

/** 重置各用例共享的 mock 状态 */
beforeEach(() => {
	mockTimeline.events = [];
	mockJobsState.jobs = [];
	mockJobsState.loading = false;
	mockJobsState.error = null;
	mockPluginSections.length = 0;
});

describe('AgentSessionOverviewPanel', () => {
	it('展示标题、环境字段与估算上下文，并支持折叠与关闭', () => {
		const onClose = jest.fn();
		render(<AgentSessionOverviewPanel {...buildProps({ onClose })} />);
		expect(screen.getByText('agent.sessionOverview.title')).toBeTruthy();
		expect(screen.getByText('/repo')).toBeTruthy();
		expect(screen.getByText('thread-1')).toBeTruthy();
		expect(screen.getByText('DeepSeek V4')).toBeTruthy();
		expect(screen.getByText('50K / 200K tokens')).toBeTruthy();
		expect(screen.getByText('25.0%')).toBeTruthy();
		expect(screen.getByText('agent.sessionOverview.context.sourceEstimate')).toBeTruthy();
		const environmentHead = screen.getByRole('button', { name: 'agent.sessionOverview.section.environment' });
		fireEvent.click(environmentHead);
		expect(environmentHead.getAttribute('aria-expanded')).toBe('false');
		expect(screen.queryByText('/repo')).toBeNull();
		fireEvent.click(environmentHead);
		expect(screen.getByText('/repo')).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: 'common.close' }));
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it('权威 usage 优先于估算，并渲染增量与时间线图表', () => {
		mockTimeline.events = timelineEvents();
		const { container } = render(<AgentSessionOverviewPanel {...buildProps()} />);
		expect(screen.getByText('agent.sessionOverview.context.sourceProvider')).toBeTruthy();
		expect(screen.getByText('60 / 200K tokens')).toBeTruthy();
		const deltaChart = screen.getByRole('img', { name: 'agent.sessionOverview.increments.aria' });
		expect(deltaChart.querySelectorAll('rect')).toHaveLength(2);
		const totalChart = screen.getByRole('img', { name: 'agent.sessionOverview.timeline.aria' });
		expect(totalChart.querySelectorAll('rect')).toHaveLength(4);
		expect(totalChart.querySelectorAll('circle')).toHaveLength(1);
		expect(container.querySelector('[data-session-overview-section="increments"]')).not.toBeNull();
	});

	it('无上下文数据且无事件时显示空态', () => {
		render(<AgentSessionOverviewPanel {...buildProps({ contextMeter: null })} />);
		expect(screen.getAllByText('agent.sessionOverview.context.empty').length).toBe(1);
		expect(screen.getAllByText('agent.sessionOverview.increments.empty').length).toBe(1);
		expect(screen.getAllByText('agent.sessionOverview.timeline.empty').length).toBe(1);
	});

	it('子智能体分区渲染状态与耗时并可跳转', () => {
		const onSelectAgent = jest.fn();
		const onOpenAgentsView = jest.fn();
		const { container } = render(
			<AgentSessionOverviewPanel {...buildProps({ agentSession: agentSession(), onSelectAgent, onOpenAgentsView })} />,
		);
		const section = container.querySelector('[data-session-overview-section="subagents"]') as HTMLElement;
		expect(within(section).getByText('Reviewer')).toBeTruthy();
		expect(within(section).getByText('agent.session.status.running')).toBeTruthy();
		expect(within(section).getByText('Indexer')).toBeTruthy();
		fireEvent.click(within(section).getByText('Reviewer'));
		expect(onSelectAgent).toHaveBeenCalledWith('a1');
		expect(onOpenAgentsView).toHaveBeenCalledTimes(1);
		fireEvent.click(within(section).getByRole('button', { name: 'agent.sessionOverview.subagents.viewAll' }));
		expect(onOpenAgentsView).toHaveBeenCalledTimes(2);
	});

	it('后台任务分区显示任务行并支持查看全部', () => {
		mockJobsState.jobs = [
			{ id: 'j1', label: 'Build project', status: 'running' },
			{ id: 'j2', label: 'Run e2e', status: 'completed' },
		];
		const onOpenJobsView = jest.fn();
		render(<AgentSessionOverviewPanel {...buildProps({ onOpenJobsView })} />);
		expect(screen.getByText('Build project')).toBeTruthy();
		expect(screen.getByText('agent.asyncJobs.statusRunning')).toBeTruthy();
		expect(screen.getByText('Run e2e')).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: 'agent.sessionOverview.jobs.viewAll' }));
		expect(onOpenJobsView).toHaveBeenCalledTimes(1);
	});

	it('插件分区按 order 与原生分区统一排序并过滤空标题', () => {
		mockTimeline.events = timelineEvents();
		mockPluginSections.push(
			{ entryId: 'dsh-context', order: 10, pluginId: 'dsh-context', slotId: 'conversation.session.panel.section', meta: { title: 'Plugin Context' } },
			{ pluginId: 'bad', slotId: 'conversation.session.panel.section', meta: {} },
		);
		const { container } = render(<AgentSessionOverviewPanel {...buildProps()} />);
		const ids = Array.from(container.querySelectorAll('[data-session-overview-section]')).map((node) =>
			node.getAttribute('data-session-overview-section'),
		);
		expect(ids).toEqual(['environment', 'context', 'plugin:dsh-context', 'increments', 'timeline', 'subagents', 'jobs']);
		const slot = screen.getByTestId('plugin-slot');
		expect(slot.getAttribute('data-slot')).toBe('conversation.session.panel.section');
		expect(slot.getAttribute('data-only')).toBe('dsh-context');
		expect(screen.getByText('Plugin Context')).toBeTruthy();
	});
});
