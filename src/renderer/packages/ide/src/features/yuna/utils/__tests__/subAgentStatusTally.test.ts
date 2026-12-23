/**
 * 子代理卡片组完成度汇总测试：覆盖空组、混合状态、未知状态与完成比例文本。
 */
import {
	summarizeSubAgentStatuses,
	type SubAgentStatusLike,
} from '../../../../../../agent-chat/src/utils/subAgentStatusTally';

/** 构造仅含状态字段的汇总输入条目 */
function makeAgent(status: string): SubAgentStatusLike {
	return { status };
}

describe('summarizeSubAgentStatuses', () => {
	/** 空卡片组：总数为 0，完成比例为 0/0，全部计数为 0 */
	it('空卡片组返回零计数与 0/0 完成文本', () => {
		const summary = summarizeSubAgentStatuses([]);
		expect(summary).toEqual({
			total: 0,
			completed: 0,
			running: 0,
			failed: 0,
			pending: 0,
			stopped: 0,
			closed: 0,
			other: 0,
			completionText: '0/0',
		});
	});

	/** 混合状态：按 agent.status 分别累计，完成文本仅统计 completed */
	it('按 status 累计各类状态并给出完成比例', () => {
		const summary = summarizeSubAgentStatuses([
			makeAgent('completed'),
			makeAgent('completed'),
			makeAgent('running'),
			makeAgent('failed'),
			makeAgent('waiting_input'),
			makeAgent('stopped'),
			makeAgent('closed'),
		]);
		expect(summary.total).toBe(7);
		expect(summary.completed).toBe(2);
		expect(summary.running).toBe(1);
		expect(summary.failed).toBe(1);
		expect(summary.pending).toBe(1);
		expect(summary.stopped).toBe(1);
		expect(summary.closed).toBe(1);
		expect(summary.other).toBe(0);
		expect(summary.completionText).toBe('2/7');
	});

	/** 未知状态：不得计入完成或失败，统一归入 other */
	it('未知状态归入 other 且不影响完成比例', () => {
		const summary = summarizeSubAgentStatuses([
			makeAgent('completed'),
			makeAgent('archived'),
			makeAgent('mystery'),
		]);
		expect(summary.completed).toBe(1);
		expect(summary.other).toBe(2);
		expect(summary.completionText).toBe('1/3');
	});

	/** waiting_input 语义为等待输入，单独计入 pending */
	it('waiting_input 计入 pending 而非其他状态', () => {
		const summary = summarizeSubAgentStatuses([makeAgent('waiting_input')]);
		expect(summary.pending).toBe(1);
		expect(summary.other).toBe(0);
		expect(summary.completionText).toBe('0/1');
	});
});
