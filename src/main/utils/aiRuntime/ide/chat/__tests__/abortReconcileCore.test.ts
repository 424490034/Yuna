/**
 * 中止对账判定测试（症状「终止并发送后新消息不触发回复」的核心防线）。
 *
 * 终止并发送时：旧轮被中止并 keep-head，其收尾会立刻续发队首新轮；
 * 延迟对账跨越整个新轮首包耗时（LLM 常超 3s）。若对账只按线程 id 认领，
 * 新轮会被当成残留轮强杀 —— 模型被终止、新消息不回复、须手动重发。
 */
import { shouldForceAbortReconcile } from '../abortReconcileCore';

type Entry = { id: string };

const oldTurn: Entry = { id: 'old-turn' };
const newTurn: Entry = { id: 'new-turn' };

describe('shouldForceAbortReconcile', () => {
	it('当前轮即被中止的轮次：强制收敛（工具悬挂兜底）', () => {
		expect(shouldForceAbortReconcile({ current: oldTurn, expected: oldTurn })).toBe(true);
	});

	it('当前轮是中止后新登记的队首轮：豁免，不得强杀', () => {
		expect(shouldForceAbortReconcile({ current: newTurn, expected: oldTurn })).toBe(false);
	});

	it('已无运行轮（按预期收敛）：不动', () => {
		expect(shouldForceAbortReconcile({ current: null, expected: oldTurn })).toBe(false);
		expect(shouldForceAbortReconcile({ current: undefined, expected: oldTurn })).toBe(false);
	});

	it('中止时本就没有运行轮：不因后续新轮而强制收敛', () => {
		expect(shouldForceAbortReconcile({ current: newTurn, expected: null })).toBe(false);
		expect(shouldForceAbortReconcile({ current: null, expected: null })).toBe(false);
	});

	it('不同线程各自的轮次不会互相误认（身份为对象引用比对）', () => {
		const otherThreadTurn: Entry = { id: 'old-turn' };
		expect(shouldForceAbortReconcile({ current: otherThreadTurn, expected: oldTurn })).toBe(false);
	});
});
