// info 会话列表行摘要组件测试：相对时间、状态、用量占位与选中不回归

import { fireEvent, render } from '@testing-library/react';
import { AgentSessionPanel } from '../../../../../../../agent-chat/src/components/panel/AgentSessionPanel';
import { createTranslate } from '../../../../../../../agent-chat/src/i18n';
import type { AgentSessionState } from '../../../../../../../agent-chat/src/hooks/useAgentSession';
import type { AgentSessionSnapshotAgent } from '../../../../../../../agent-chat/src/types/agentSessionTypes';

jest.mock('../../../../../../../agent-chat/src/components/panel/ChatMarkdown', () => ({ ChatMarkdown: () => null }));
jest.mock('../../../../../../../agent-chat/src/components/panel/AgentStructuredResultCard', () => ({ AgentStructuredResultCard: () => null }));

/** 固定当前时间，确保相对时间断言稳定 */
const NOW = new Date('2026-12-04T12:00:00Z').getTime();

/** 一分钟毫秒 */
const MINUTE = 60_000;

/** 一小时毫秒 */
const HOUR = 60 * MINUTE;

/** 一天毫秒 */
const DAY = 24 * HOUR;

/** 构造子任务条目（带助手回复以满足列表投影） */
function makeAgent(params: {
	id: string;
	title: string;
	startedAt: number;
	updatedAt: number;
	status: AgentSessionSnapshotAgent['status'];
	usage?: AgentSessionSnapshotAgent['usage'];
	readOnly?: boolean;
}): AgentSessionSnapshotAgent {
	return {
		id: params.id,
		parentAgentId: null,
		parentToolCallId: '',
		title: params.title,
		runProfile: 'full',
		background: false,
		status: params.status,
		lastOutputSummary: '',
		lastInputSummary: '',
		lastResultSummary: '',
		transcriptPath: null,
		startedAt: params.startedAt,
		updatedAt: params.updatedAt,
		closedAt: null,
		contextMode: 'none',
		contextTurns: null,
		childAgentIds: [],
		lastError: null,
		usage: params.usage,
		readOnly: params.readOnly,
		messages: [{ role: 'assistant', content: `${params.title} 已完成` }],
	};
}

/** 构造四行会话状态（按 startedAt 升序排列） */
function makeSession(): AgentSessionState {
	return {
		agentsById: {
			a: makeAgent({
				id: 'a',
				title: '任务A',
				startedAt: 1,
				updatedAt: NOW - 3 * MINUTE - 500,
				status: 'completed',
				usage: { inputTokens: 1200, outputTokens: 800, totalTokens: 2000 },
				readOnly: true,
			}),
			b: makeAgent({
				id: 'b',
				title: '任务B',
				startedAt: 2,
				updatedAt: NOW - 2 * HOUR,
				status: 'failed',
			}),
			c: makeAgent({
				id: 'c',
				title: '任务C',
				startedAt: 3,
				updatedAt: NOW - 30_000,
				status: 'running',
				usage: { inputTokens: 1000, outputTokens: 500 },
			}),
			d: makeAgent({
				id: 'd',
				title: '任务D',
				startedAt: 4,
				updatedAt: NOW - 10 * DAY,
				status: 'stopped',
			}),
		},
		selectedAgentId: 'a',
		selectionPinned: true,
		pendingUserInput: null,
		navScopeAgentIds: null,
	};
}

/** 渲染面板并返回容器与选中回调 */
function renderPanel() {
	const onSelectAgent = jest.fn();
	const view = render(
		<AgentSessionPanel
			t={createTranslate('zh-CN')}
			session={makeSession()}
			threadId="t1"
			onClose={() => undefined}
			onSelectAgent={onSelectAgent}
		/>
	);
	return { ...view, onSelectAgent };
}

/** 取导航列表行元素 */
function rows(container: HTMLElement): HTMLElement[] {
	return Array.from(container.querySelectorAll<HTMLElement>('.ref-agent-session-agent-row'));
}

describe('AgentSessionPanel 会话列表行摘要', () => {
	beforeEach(() => {
		jest.spyOn(Date, 'now').mockReturnValue(NOW);
	});

	afterEach(() => {
		jest.restoreAllMocks();
	});

	it('按更新时间展示刚刚 / 分钟前 / 小时前 / 日期', () => {
		const { container } = renderPanel();
		const labels = Array.from(
			container.querySelectorAll('.ref-agent-session-agent-row-time')
		).map((node) => node.textContent ?? '');
		expect(labels[0]).toBe('3 分钟前');
		expect(labels[1]).toBe('2 小时前');
		expect(labels[2]).toBe('刚刚');
		expect(labels[3]).toContain('2026');
	});

	it('复用现有状态文案展示每一行状态', () => {
		const { container } = renderPanel();
		const labels = Array.from(
			container.querySelectorAll('.ref-agent-session-agent-row-status')
		).map((node) => node.textContent ?? '');
		expect(labels).toEqual(['已完成', '失败', '运行中', '已停止']);
	});

	it('无用量时展示占位而不伪造数值', () => {
		const { container } = renderPanel();
		const secondRow = rows(container)[1];
		expect(secondRow.querySelector('.ref-agent-session-agent-row-usage')).toBeNull();
		expect(secondRow.querySelector('.ref-agent-session-agent-row-usage-empty')?.textContent).toBe(
			'无用量'
		);
	});

	it('有用量时展示 token 摘要', () => {
		const { container } = renderPanel();
		const list = rows(container);
		expect(list[0].querySelector('.ref-agent-session-agent-row-usage')?.textContent).toBe('Tokens 2K');
		expect(list[2].querySelector('.ref-agent-session-agent-row-usage')?.textContent).toBe('Tokens 1.5K');
	});

	it('选中态与导航点击逻辑保持不变', () => {
		const { container, onSelectAgent } = renderPanel();
		const list = rows(container);
		expect(list[0].getAttribute('aria-selected')).toBe('true');
		expect(list[0].className).toContain('is-active');
		expect(list[1].getAttribute('aria-selected')).toBe('false');
		fireEvent.click(list[1]);
		expect(onSelectAgent).toHaveBeenCalledWith('b');
	});

	it('只读徽标仍随选中会话展示', () => {
		const { getByText } = renderPanel();
		expect(getByText('只读')).not.toBeNull();
	});
});
