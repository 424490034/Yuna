import { fireEvent, render, screen } from '@testing-library/react';
import type { TFunction } from '../../../../../../../agent-chat/src/i18n';
import { SessionInfoPanel, type SessionInfoData } from '../../../../../../../agent-chat/src/components/panel/SessionInfoPanel';

/** 翻译桩：直接返回 key，便于断言各区块与标签 */
const t: TFunction = (key) => key;

/** 完整会话快照：覆盖身份、上下文与消息/Token/费用统计 */
const fullData: SessionInfoData = {
	threadId: 'thread-abc',
	workspace: 'D:/code/demo',
	model: 'gpt-5-codex',
	messageCount: 7,
	contextMeter: {
		maxTokens: 200_000,
		windowTokens: 272_000,
		usedEstimate: { tokens: 182_440, confidence: 'high' },
		isDefaultMax: true,
	},
	cost: {
		sessionCost: 1.23,
		turnCost: 0.05,
		currency: 'USD',
		buckets: { cacheRead: 0.2, cacheWrite: 0.3, input: 0.5, output: 0.23 },
		tokens: { cacheRead: 1_000, cacheWrite: 0, input: 2_000, output: 300 },
		saved: 0.1,
	},
};

/** 打开入口浮层 */
function openPanel(data: SessionInfoData | null): void {
	render(<SessionInfoPanel t={t} data={data} />);
	fireEvent.click(screen.getByRole('button', { name: 'agent.sessionInfo.trigger' }));
}

describe('SessionInfoPanel', () => {
	// 有数据时渲染身份、上下文与统计三类区块
	it('有数据时渲染 Identity/Context/Messages/Tokens/Cost', () => {
		openPanel(fullData);

		expect(screen.getByRole('dialog')).not.toBeNull();
		expect(screen.getByText('agent.sessionInfo.identity')).not.toBeNull();
		expect(screen.getByText('agent.sessionInfo.threadId')).not.toBeNull();
		expect(screen.getByText('thread-abc')).not.toBeNull();
		expect(screen.getByText('agent.sessionInfo.workspace')).not.toBeNull();
		expect(screen.getByText('agent.sessionInfo.model')).not.toBeNull();

		expect(screen.getByText('agent.sessionInfo.context')).not.toBeNull();
		expect(screen.getByRole('group')).not.toBeNull();
		expect(screen.getByText('agent.sessionInfo.contextUsage')).not.toBeNull();

		expect(screen.getByText('agent.sessionInfo.stats')).not.toBeNull();
		expect(screen.getByText('agent.sessionInfo.messages')).not.toBeNull();
		expect(screen.getByText('7')).not.toBeNull();
		expect(screen.getByText('agent.sessionInfo.tokens')).not.toBeNull();
		expect(screen.getByText('3.3K')).not.toBeNull();
		expect(screen.getByText('agent.sessionInfo.cost')).not.toBeNull();
		expect(screen.getByText('$1.23')).not.toBeNull();
	});

	// 缺失字段不渲染对应行，也不臆造 0
	it('缺字段时不渲染空行', () => {
		openPanel({
			threadId: 'thread-only',
			workspace: null,
			model: null,
			messageCount: null,
			contextMeter: null,
			cost: null,
		});

		expect(screen.getByText('thread-only')).not.toBeNull();
		expect(screen.queryByText('agent.sessionInfo.workspace')).toBeNull();
		expect(screen.queryByText('agent.sessionInfo.model')).toBeNull();
		expect(screen.queryByText('agent.sessionInfo.context')).toBeNull();
		expect(screen.queryByText('agent.sessionInfo.stats')).toBeNull();
		expect(screen.queryByText('agent.sessionInfo.messages')).toBeNull();
		expect(screen.queryByText('agent.sessionInfo.tokens')).toBeNull();
		expect(screen.queryByText('agent.sessionInfo.cost')).toBeNull();
	});

	// 入口可打开并关闭
	it('入口可打开关闭', () => {
		openPanel(fullData);
		expect(screen.getByRole('dialog')).not.toBeNull();

		fireEvent.click(screen.getByRole('button', { name: 'common.close' }));
		expect(screen.queryByRole('dialog')).toBeNull();
	});

	// 无会话快照时不渲染入口
	it('无会话数据时不渲染入口', () => {
		render(<SessionInfoPanel t={t} data={null} />);
		expect(screen.queryByRole('button', { name: 'agent.sessionInfo.trigger' })).toBeNull();
	});
});
