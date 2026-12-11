import {
	selectIdleTerminalSessionIds,
	type TerminalSessionIdleView,
} from '../terminalIdleReapCore';

const alive = { isDestroyed: () => false };
const dead = { isDestroyed: () => true };

const view = (over: Partial<TerminalSessionIdleView>): TerminalSessionIdleView => ({
	id: 's1',
	subscribers: [],
	origin: 'window',
	ownerWinId: 'w1',
	lastActivity: 1000,
	...over,
});

describe('selectIdleTerminalSessionIds', () => {
	it('idleMs<=0 禁用：返回空', () => {
		expect(selectIdleTerminalSessionIds([view({})], 0, 9999)).toEqual([]);
		expect(selectIdleTerminalSessionIds([view({})], -1, 9999)).toEqual([]);
		expect(selectIdleTerminalSessionIds([view({})], NaN, 9999)).toEqual([]);
	});

	it('有存活订阅者的会话不回收', () => {
		expect(
			selectIdleTerminalSessionIds([view({ subscribers: [alive] })], 10_000, 999_999),
		).toEqual([]);
	});

	it('只有已销毁订阅者按空闲判定', () => {
		expect(
			selectIdleTerminalSessionIds([view({ subscribers: [dead] })], 10_000, 999_999),
		).toEqual(['s1']);
		// 恰好等于阈值即期满（>= 语义）
		expect(
			selectIdleTerminalSessionIds([view({ subscribers: [dead] })], 10_000, 11_000),
		).toEqual(['s1']);
		expect(
			selectIdleTerminalSessionIds([view({ subscribers: [dead] })], 10_000, 10_999),
		).toEqual([]);
	});

	it('agent 会话 owner 未知时保守保留', () => {
		expect(
			selectIdleTerminalSessionIds(
				[view({ origin: 'agent', ownerWinId: null })],
				10_000,
				999_999,
			),
		).toEqual([]);
	});

	it('agent 会话 owner 已知按空闲回收', () => {
		expect(
			selectIdleTerminalSessionIds(
				[view({ origin: 'agent', ownerWinId: 'w9' })],
				10_000,
				999_999,
			),
		).toEqual(['s1']);
	});

	it('lastActivity 未知立即期满', () => {
		expect(selectIdleTerminalSessionIds([view({ lastActivity: null })], 10_000, 1)).toEqual([
			's1',
		]);
		expect(selectIdleTerminalSessionIds([view({ lastActivity: NaN })], 10_000, 1)).toEqual([
			's1',
		]);
	});

	it('多条会话保持输入顺序', () => {
		const views = [
			view({ id: 'a', lastActivity: 1 }),
			view({ id: 'b', subscribers: [alive] }),
			view({ id: 'c', lastActivity: 5 }),
		];
		expect(selectIdleTerminalSessionIds(views, 10, 100)).toEqual(['a', 'c']);
	});
});
