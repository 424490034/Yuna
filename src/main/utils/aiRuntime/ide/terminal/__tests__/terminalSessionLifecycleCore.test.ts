/**
 * terminalSessionLifecycleCore 测试 — 终端收尾状态机与分平台收尾计划。
 *
 * 覆盖：kill 只进入 closing、退出后进入 exited 且保留输出、保留期结束才 disposed、
 * 一次性命令退出即进入 detached 保留、重复 kill 幂等、强杀升级与清理截止。
 */

import {
	createTerminalLifecycle,
	planTerminalTeardown,
	reduceTerminalLifecycle,
} from '../terminalSessionLifecycleCore';

describe('reduceTerminalLifecycle 收尾状态机', () => {
	it('初始为 running 且无收尾标记', () => {
		const state = createTerminalLifecycle();
		expect(state.phase).toBe('running');
		expect(state.killRequested).toBe(false);
		expect(state.escalated).toBe(false);
		expect(state.outputRetained).toBe(false);
	});

	it('kill 只进入 closing，不立即 disposed（保留会话表项等待退出）', () => {
		const state = reduceTerminalLifecycle(createTerminalLifecycle(), { type: 'kill' });
		expect(state.phase).toBe('closing');
		expect(state.killRequested).toBe(true);
		expect(state.outputRetained).toBe(false);
	});

	it('重复 kill 幂等，保持 closing', () => {
		const once = reduceTerminalLifecycle(createTerminalLifecycle(), { type: 'kill' });
		const twice = reduceTerminalLifecycle(once, { type: 'kill' });
		expect(twice.phase).toBe('closing');
		expect(twice.killRequested).toBe(true);
	});

	it('closing 后观察到退出 → exited 且输出保留', () => {
		const closing = reduceTerminalLifecycle(createTerminalLifecycle(), { type: 'kill' });
		const exited = reduceTerminalLifecycle(closing, { type: 'exit' });
		expect(exited.phase).toBe('exited');
		expect(exited.outputRetained).toBe(true);
	});

	it('running 直接退出 → exited 且输出保留（一次性命令退出即接管输出）', () => {
		const exited = reduceTerminalLifecycle(createTerminalLifecycle(), { type: 'exit' });
		expect(exited.phase).toBe('exited');
		expect(exited.outputRetained).toBe(true);
	});

	it('exited 保留期结束后 disposed，输出不再保留', () => {
		const exited = reduceTerminalLifecycle(createTerminalLifecycle(), { type: 'exit' });
		const disposed = reduceTerminalLifecycle(exited, { type: 'retainExpired' });
		expect(disposed.phase).toBe('disposed');
		expect(disposed.outputRetained).toBe(false);
	});

	it('exited 上再次 kill 直接 disposed（用户显式关闭已退出会话）', () => {
		const exited = reduceTerminalLifecycle(createTerminalLifecycle(), { type: 'exit' });
		const disposed = reduceTerminalLifecycle(exited, { type: 'kill' });
		expect(disposed.phase).toBe('disposed');
	});

	it('closing 上升级强杀只置 escalated', () => {
		const closing = reduceTerminalLifecycle(createTerminalLifecycle(), { type: 'kill' });
		const escalated = reduceTerminalLifecycle(closing, { type: 'escalate' });
		expect(escalated.phase).toBe('closing');
		expect(escalated.escalated).toBe(true);
	});

	it('disposed 后任何事件均为无操作', () => {
		const disposed = reduceTerminalLifecycle(createTerminalLifecycle(), { type: 'dispose' });
		expect(reduceTerminalLifecycle(disposed, { type: 'kill' }).phase).toBe('disposed');
		expect(reduceTerminalLifecycle(disposed, { type: 'exit' }).phase).toBe('disposed');
		expect(reduceTerminalLifecycle(disposed, { type: 'retainExpired' }).phase).toBe('disposed');
	});
});

describe('planTerminalTeardown 分平台收尾计划', () => {
	it('Windows 启用进程树强杀且升级延迟更短', () => {
		const win = planTerminalTeardown('win32');
		const posix = planTerminalTeardown('linux');
		expect(win.forceTreeKill).toBe(true);
		expect(posix.forceTreeKill).toBe(false);
		expect(win.forceKillDelayMs).toBeLessThan(posix.forceKillDelayMs);
	});

	it('收尾计划包含输出冲刷与 detached 保留窗口', () => {
		const plan = planTerminalTeardown('linux');
		expect(plan.outputDrainMs).toBeGreaterThan(0);
		expect(plan.detachedRetainMs).toBeGreaterThan(plan.outputDrainMs);
	});
});
