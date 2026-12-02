// info 宿主驻留判定单测：有工作或启用的来源时驻留，暂停且无工单时退出

import {
  livenessOf,
  shouldKeepEngineRunning,
  shouldKeepRunningOnAllWindowsClosed,
} from './engineHost';
import type { SuperAgentRuntime } from './runtime';

describe('shouldKeepEngineRunning', () => {
	it('未初始化运行时不驻留', () => {
		expect(
			shouldKeepEngineRunning({ running: false, openTickets: 0, enabledSources: 2, paused: false }),
		).toBe(false);
	});

	it('有开启中的工单即驻留（哪怕已暂停）', () => {
		expect(
			shouldKeepEngineRunning({ running: true, openTickets: 1, enabledSources: 0, paused: true }),
		).toBe(true);
	});

	it('无工单但有启用的来源且未暂停时驻留', () => {
		expect(
			shouldKeepEngineRunning({ running: true, openTickets: 0, enabledSources: 1, paused: false }),
		).toBe(true);
	});

	it('无工单、无来源时不驻留', () => {
		expect(
			shouldKeepEngineRunning({ running: true, openTickets: 0, enabledSources: 0, paused: false }),
		).toBe(false);
	});

	it('已暂停且无工单时不驻留（避免无意义常驻）', () => {
		expect(
			shouldKeepEngineRunning({ running: true, openTickets: 0, enabledSources: 2, paused: true }),
		).toBe(false);
	});
});

describe('shouldKeepRunningOnAllWindowsClosed', () => {
	it('运行时未初始化时按原行为退出', () => {
		expect(shouldKeepRunningOnAllWindowsClosed(() => undefined)).toBe(false);
	});

	it('运行时读取异常时按不驻留处理（保证可退出）', () => {
		const broken = {
			get domain(): never {
				throw new Error('db closed');
			},
			viewHost: () => ({ sources: [] }),
			isPaused: () => false,
		} as unknown as SuperAgentRuntime;
		expect(shouldKeepRunningOnAllWindowsClosed(() => broken)).toBe(false);
	});

	it('有开启工单时驻留', () => {
		const runtime = {
			domain: { listOpenTickets: () => [{ id: 'T-1' }] },
			viewHost: () => ({ sources: [] }),
			isPaused: () => false,
		} as unknown as SuperAgentRuntime;
		expect(shouldKeepRunningOnAllWindowsClosed(() => runtime)).toBe(true);
	});
});

describe('livenessOf', () => {
	it('按运行时的工单、来源与暂停状态取快照', () => {
		const runtime = {
			domain: { listOpenTickets: () => [{ id: 'T-1' }, { id: 'T-2' }] },
			viewHost: () => ({ sources: [{ id: 'im' }] }),
			isPaused: () => true,
		} as unknown as SuperAgentRuntime;
		expect(livenessOf(runtime)).toEqual({
			running: true,
			openTickets: 2,
			enabledSources: 1,
			paused: true,
		});
	});
});
