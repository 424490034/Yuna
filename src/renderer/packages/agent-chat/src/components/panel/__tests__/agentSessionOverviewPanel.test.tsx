import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { DshSessionEvent } from '../../../vendor/shared/ide/dshSessionEventTypes';
import type { AgentSessionState } from '../../../hooks/useAgentSession';
import type { AgentLifecycleStatus, AgentSessionSnapshotAgent } from '../../../types/agentSessionTypes';
import type { ComposerContextMeterState } from '../ComposerGitBranchRow';

/** 可变的事件 mock（各用例按需替换） */
const mockTimeline: { events: DshSessionEvent[] } = { events: [] };
/** 后台任务 mock 项类型 */
interface MockJob {
	id: string;
	label: string;
	status: 'running' | 'completed' | 'failed' | 'cancelled';
	type?: string;
	startTime?: number;
	endTime?: number;
	progressText?: string;
	step?: string;
	fileChanges?: { count: number; files: string[] };
	commands?: { name?: string; label: string; state: 'run' | 'ok' | 'err' | 'unknown' }[];
}
/** 可变的后台任务 mock */
const mockJobsState: {
	jobs: MockJob[];
	loading: boolean;
	error: string | null;
} = { jobs: [], loading: false, error: null };
/** 可变的后台任务 hook mock（用于断言 active/threadId 入参） */
const mockAsyncJobsHook = jest.fn((..._args: unknown[]) => mockJobsState);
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
	useAsyncJobs: (...args: unknown[]) => mockAsyncJobsHook(...args),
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
	const templates: Record<string, string> = {
		'agent.sessionOverview.context.percent': '{{percent}}%',
		'agent.sessionOverview.context.cacheHit': '缓存命中率',
		'agent.sessionOverview.context.remaining': '剩余窗口',
		'agent.sessionOverview.context.threshold': '压缩阈值',
		'agent.sessionOverview.context.cumulative': '累计消耗',
		'agent.sessionOverview.agents.summary':
			'运行中 {{running}} · 等待输入 {{waiting}} · 已完成 {{completed}} · 失败 {{failed}}',
		'agent.sessionOverview.jobs.summary':
			'运行中 {{running}} · 已完成 {{completed}} · 失败 {{failed}} · 已取消 {{cancelled}}',
		'agent.sessionOverview.summary.turnsSteps': '{{turns}} 轮 / {{steps}} 步',
		'agent.sessionOverview.summary.duration': '耗时 {{duration}}',
		'agent.sessionOverview.summary.compactions': '压缩 {{count}} 次',
		'agent.sessionOverview.detail.open': '详细诊断',
		'agent.sessionOverview.detail.title': '会话诊断',
		'agent.sessionOverview.detail.subtitle': '{{model}} · 会话 {{thread}}',
		'agent.sessionOverview.steps.title': '步骤明细',
		'agent.sessionOverview.tooltip.firstStep': '同轮首步',
	};
	const template = templates[key] ?? key;
	return template.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => String(params?.[name] ?? ''));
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
	parentAgentId: string | null = null,
): AgentSessionSnapshotAgent {
	return {
		id,
		parentAgentId,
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
			a3: makeAgent('a3', 'Investigate', 'completed', 13000, 'a1'),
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
	mockAsyncJobsHook.mockClear();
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

	it('侧栏展示增强摘要，打开宽抽屉后可查看全部任务与智能体层级并关闭', async () => {
		mockTimeline.events = timelineEvents();
		mockJobsState.jobs = [
			{
				id: 'j1',
				label: 'Job 1',
				status: 'running',
				type: 'shell',
				startTime: 1000,
				progressText: 'Compiling',
				step: 'npm run build',
				fileChanges: { count: 2, files: ['a.ts', 'b.ts'] },
				commands: [{ name: 'npm', label: 'npm run build', state: 'run' }],
			},
			{ id: 'j2', label: 'Job 2', status: 'completed', type: 'shell', startTime: 1000, endTime: 1500 },
			{ id: 'j3', label: 'Job 3', status: 'failed', type: 'shell', startTime: 2000 },
			{ id: 'j4', label: 'Job 4', status: 'cancelled', type: 'shell', startTime: 2000, endTime: 2200 },
			{ id: 'j5', label: 'Job 5', status: 'completed', type: 'shell', startTime: 1000, endTime: 1500 },
			{ id: 'j6', label: 'Job 6', status: 'completed', type: 'shell', startTime: 1000, endTime: 1500 },
		];
		const onSelectAgent = jest.fn();
		const onOpenAgentsView = jest.fn();
		const onOpenJobsView = jest.fn();
		const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(4000);
		render(
			<AgentSessionOverviewPanel
				{...buildProps({
					agentSession: agentSession(),
					onSelectAgent,
					onOpenAgentsView,
					onOpenJobsView,
				})}
			/>,
		);
		expect(screen.getByText('2 轮 / 4 步')).toBeTruthy();
		expect(screen.getByText(/压缩 1 次/)).toBeTruthy();
		expect(screen.getByText(/缓存命中率/)).toBeTruthy();
		expect(screen.getByText(/压缩阈值/)).toBeTruthy();
		expect(screen.getByText(/累计消耗/)).toBeTruthy();
		expect(screen.getByText('运行中 1 · 等待输入 0 · 已完成 2 · 失败 0')).toBeTruthy();
		expect(screen.getByText('运行中 1 · 已完成 3 · 失败 1 · 已取消 1')).toBeTruthy();
		expect(screen.queryByText('Job 6')).toBeNull();
		fireEvent.click(screen.getByRole('button', { name: '详细诊断' }));
		await waitFor(() => {
			expect(document.querySelectorAll('[data-drawer-section]')).toHaveLength(7);
		});
		expect(screen.getByText('Job 6')).toBeTruthy();
		expect(screen.getByText('会话诊断')).toBeTruthy();
		const drawer = document.querySelector('.ref-session-overview-drawer') as HTMLElement;
		expect(within(drawer).getAllByText('步骤明细').length).toBeGreaterThan(0);
		expect(within(drawer).getByText('Investigate')).toBeTruthy();
		expect(document.querySelectorAll('.ref-session-overview-step-row')).toHaveLength(4);
		fireEvent.click(within(drawer).getByText('Reviewer'));
		expect(onSelectAgent).toHaveBeenCalledWith('a1');
		expect(onOpenAgentsView).toHaveBeenCalledTimes(1);
		const closeButton = drawer.querySelector('.ref-session-overview-action[aria-label="common.close"]');
		expect(closeButton).not.toBeNull();
		if (closeButton) {
			fireEvent.click(closeButton);
		}
		await waitFor(() => {
			expect(document.querySelectorAll('[data-drawer-section]')).toHaveLength(0);
		});
		nowSpy.mockRestore();
	});

	it('任务 hook 仅在任务区展开或抽屉打开时激活且只调用一次', async () => {
		render(<AgentSessionOverviewPanel {...buildProps()} />);
		expect(mockAsyncJobsHook).toHaveBeenCalledTimes(1);
		expect(mockAsyncJobsHook).toHaveBeenLastCalledWith(true, 'thread-1');
		fireEvent.click(screen.getByRole('button', { name: 'agent.sessionOverview.section.jobs' }));
		expect(mockAsyncJobsHook).toHaveBeenLastCalledWith(false, 'thread-1');
		const callsBeforeOpen = mockAsyncJobsHook.mock.calls.length;
		fireEvent.click(screen.getByRole('button', { name: '详细诊断' }));
		expect(mockAsyncJobsHook.mock.calls.length).toBe(callsBeforeOpen + 1);
		expect(mockAsyncJobsHook).toHaveBeenLastCalledWith(true, 'thread-1');
		await waitFor(() => {
			expect(document.querySelectorAll('[data-drawer-section]').length).toBeGreaterThan(0);
		});
	});
});
