/**
 * 子代理卡片组完成度摘要组件测试：验证空组不渲染、完成比例文案与失败/运行中计数。
 */
import { render } from '@testing-library/react';
import { defaultT } from '../../../../../../../agent-chat/src/i18n';
import type {
	AgentLifecycleStatus,
	AgentSessionSnapshotAgent,
} from '../../../../../../../agent-chat/src/types/agentSessionTypes';
import { SubAgentTaskTally } from '../../../../../../../agent-chat/src/components/panel/SubAgentTaskTally';

/** 构造仅关注状态的子代理快照条目 */
function makeAgent(
	id: string,
	status: AgentLifecycleStatus
): AgentSessionSnapshotAgent {
	return {
		id,
		parentAgentId: null,
		parentToolCallId: `call-${id}`,
		title: `任务 ${id}`,
		runProfile: 'full',
		background: true,
		status,
		lastOutputSummary: '',
		lastInputSummary: '',
		lastResultSummary: '',
		transcriptPath: null,
		startedAt: 0,
		updatedAt: 0,
		closedAt: null,
		contextMode: 'none',
		contextTurns: null,
		childAgentIds: [],
		lastError: null,
		messages: [],
	};
}

/** 使用默认中文翻译渲染摘要组件 */
function renderTally(agents: readonly AgentSessionSnapshotAgent[]) {
	return render(<SubAgentTaskTally agents={agents} t={defaultT} />);
}

describe('SubAgentTaskTally', () => {
	/** 空卡片组：不渲染摘要行 */
	it('空卡片组不渲染摘要行', () => {
		const { container } = renderTally([]);
		expect(container.querySelector('.ref-sub-agent-task-tally')).toBeNull();
	});

	/** 混合状态：展示总数/完成比例，并追加失败与运行中计数 */
	it('展示完成比例并在存在失败与运行中时追加计数', () => {
		const { container } = renderTally([
			makeAgent('a', 'completed'),
			makeAgent('b', 'running'),
			makeAgent('c', 'failed'),
		]);
		const summary = container.querySelector('.ref-sub-agent-task-tally-summary');
		expect(summary?.textContent).toBe('3 个子代理 · 完成 1/3');
		expect(container.querySelector('.ref-sub-agent-task-tally-failed')?.textContent).toBe('失败 1');
		expect(container.querySelector('.ref-sub-agent-task-tally-running')?.textContent).toBe('运行中 1');
	});

	/** 全部完成：不展示失败与运行中计数，避免噪音 */
	it('全部完成时不展示失败与运行中计数', () => {
		const { container } = renderTally([
			makeAgent('a', 'completed'),
			makeAgent('b', 'completed'),
		]);
		const summary = container.querySelector('.ref-sub-agent-task-tally-summary');
		expect(summary?.textContent).toBe('2 个子代理 · 完成 2/2');
		expect(container.querySelector('.ref-sub-agent-task-tally-failed')).toBeNull();
		expect(container.querySelector('.ref-sub-agent-task-tally-running')).toBeNull();
	});
});
