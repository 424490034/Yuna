/**
 * terminalSessionReapCore 测试 — 孤儿会话判定（窗口会话无存活订阅者即孤儿；agent 会话按归属窗口存活判定）
 */
import { selectOrphanTerminalSessionIds, type TerminalSessionReapView } from '../terminalSessionReapCore';

/** 构造订阅者视图（可指定销毁状态） */
function makeSubscriber(destroyed = false): { isDestroyed(): boolean } {
	return { isDestroyed: () => destroyed };
}

/** 构造会话判定视图 */
function makeView(
	id: string,
	subscribers: { isDestroyed(): boolean }[],
	scope?: { origin: 'window' | 'agent'; ownerWinId?: string | null },
): TerminalSessionReapView {
	return {
		id,
		subscribers,
		...(scope ? { origin: scope.origin, ownerWinId: scope.ownerWinId ?? null } : {}),
	};
}

describe('selectOrphanTerminalSessionIds 孤儿会话判定', () => {
	it('无订阅者会话判定为孤儿', () => {
		const ids = selectOrphanTerminalSessionIds([makeView('a', [])]);
		expect(ids).toEqual(['a']);
	});

	it('全部订阅者已销毁的会话判定为孤儿', () => {
		const ids = selectOrphanTerminalSessionIds([
			makeView('a', [makeSubscriber(true), makeSubscriber(true)]),
		]);
		expect(ids).toEqual(['a']);
	});

	it('存在存活订阅者的会话保留', () => {
		const ids = selectOrphanTerminalSessionIds([
			makeView('a', [makeSubscriber(true), makeSubscriber(false)]),
		]);
		expect(ids).toEqual([]);
	});

	it('混合场景：仅孤儿被回收，且保持输入顺序', () => {
		const ids = selectOrphanTerminalSessionIds([
			makeView('keep-1', [makeSubscriber(false)]),
			makeView('kill-1', []),
			makeView('kill-2', [makeSubscriber(true)]),
			makeView('keep-2', [makeSubscriber(true), makeSubscriber(false)]),
		]);
		expect(ids).toEqual(['kill-1', 'kill-2']);
	});

	it('空会话表返回空列表', () => {
		expect(selectOrphanTerminalSessionIds([])).toEqual([]);
	});
});

describe('agent 会话回收判定（按归属窗口存活）', () => {
	const aliveWins = new Set(['win-agent']);

	it('owner 窗口存活且无订阅者 → 保留（agent 后台任务可能仍在读输出）', () => {
		const ids = selectOrphanTerminalSessionIds(
			[makeView('agent-s', [], { origin: 'agent', ownerWinId: 'win-agent' })],
			aliveWins,
		);
		expect(ids).toEqual([]);
	});

	it('owner 窗口已销毁且无订阅者 → 回收', () => {
		const ids = selectOrphanTerminalSessionIds(
			[makeView('agent-s', [], { origin: 'agent', ownerWinId: 'win-dead' })],
			aliveWins,
		);
		expect(ids).toEqual(['agent-s']);
	});

	it('owner 窗口已销毁但存在存活订阅者 → 保留（全能终端正在监视）', () => {
		const ids = selectOrphanTerminalSessionIds(
			[makeView('agent-s', [makeSubscriber(false)], { origin: 'agent', ownerWinId: 'win-dead' })],
			aliveWins,
		);
		expect(ids).toEqual([]);
	});

	it('owner 未知（null）→ 保守保留不回收', () => {
		const ids = selectOrphanTerminalSessionIds(
			[makeView('agent-s', [], { origin: 'agent', ownerWinId: null })],
			aliveWins,
		);
		expect(ids).toEqual([]);
	});

	it('未提供存活窗口集合时 agent 会话保守保留', () => {
		const ids = selectOrphanTerminalSessionIds([
			makeView('agent-s', [], { origin: 'agent', ownerWinId: 'win-any' }),
		]);
		expect(ids).toEqual([]);
	});

	it('窗口会话不受存活窗口集合影响：无订阅者仍回收（现状语义）', () => {
		const ids = selectOrphanTerminalSessionIds(
			[makeView('win-s', [], { origin: 'window', ownerWinId: 'win-dead' })],
			aliveWins,
		);
		expect(ids).toEqual(['win-s']);
	});
});
