/**
 * terminalSessionScopeCore 测试 — 会话归属可见性判定（窗口级终端隔离语义）。
 *
 * 覆盖：agent 会话全窗口可见、窗口会话仅归属窗口可见、列表过滤、可见即可操作校验。
 */

import {
	isTerminalSessionVisibleToWindow,
	filterTerminalSessionsForWindow,
	type TerminalSessionScopeView,
} from '../terminalSessionScopeCore';

/** 构造会话归属视图 */
function makeScope(origin: 'window' | 'agent', ownerWinId: string | null): TerminalSessionScopeView {
	return { origin, ownerWinId };
}

describe('isTerminalSessionVisibleToWindow 会话可见性判定', () => {
	it('agent 会话对任意窗口可见', () => {
		expect(isTerminalSessionVisibleToWindow(makeScope('agent', 'win-a'), 'win-b')).toBe(true);
		expect(isTerminalSessionVisibleToWindow(makeScope('agent', null), 'win-b')).toBe(true);
	});

	it('窗口会话仅归属窗口可见', () => {
		expect(isTerminalSessionVisibleToWindow(makeScope('window', 'win-a'), 'win-a')).toBe(true);
		expect(isTerminalSessionVisibleToWindow(makeScope('window', 'win-a'), 'win-b')).toBe(false);
	});

	it('owner 缺失的窗口会话对任何窗口不可见（保守隔离）', () => {
		expect(isTerminalSessionVisibleToWindow(makeScope('window', null), 'win-a')).toBe(false);
	});
});

describe('filterTerminalSessionsForWindow 会话列表过滤', () => {
	it('仅保留 agent 会话与归属窗口会话，保持输入顺序', () => {
		const items = [
			{ id: 'own', origin: 'window' as const, ownerWinId: 'win-me' },
			{ id: 'other-editor', origin: 'window' as const, ownerWinId: 'win-other' },
			{ id: 'agent-1', origin: 'agent' as const, ownerWinId: 'win-agent' },
			{ id: 'agent-2', origin: 'agent' as const, ownerWinId: null },
		];
		const filtered = filterTerminalSessionsForWindow(items, 'win-me');
		expect(filtered.map((s) => s.id)).toEqual(['own', 'agent-1', 'agent-2']);
	});

	it('空列表返回空数组', () => {
		expect(filterTerminalSessionsForWindow([], 'win-me')).toEqual([]);
	});
});
