/**
 * 终端会话收尾测试 — kill 等待退出后清理、一次性命令 detached 输出接管。
 *
 * 通过 mock node-pty 驱动伪 pty：验证 kill 不立即删表、退出冲刷后再删表、
 * 一次性命令退出后输出仍可读取、退出后晚到的孤儿输出继续进入缓冲。
 */

// info mock node-pty：可控伪 pty（手动推送数据与退出）
const ptyMock = { spawn: jest.fn() };
jest.mock('@lydell/node-pty', () => ({ spawn: (...args: unknown[]) => ptyMock.spawn(...args) }));

import {
	createTerminalSession,
	getTerminalBuffer,
	getTerminalSession,
	killTerminalSession,
	runOneShotCommand,
	startOneShotCommandSession,
} from '../terminalSessionService';
import { planTerminalTeardown } from '../terminalSessionLifecycleCore';

/** 伪 pty 实例（不提供 pid，避免收尾升级真的调用系统进程工具） */
function makeFakePty() {
	const handlers: {
		data?: (d: string) => void;
		exit?: (e: { exitCode: number }) => void;
	} = {};
	return {
		onData: (cb: (d: string) => void) => {
			handlers.data = cb;
			return { dispose: () => undefined };
		},
		onExit: (cb: (e: { exitCode: number }) => void) => {
			handlers.exit = cb;
			return { dispose: () => undefined };
		},
		write: jest.fn(),
		kill: jest.fn(),
		resize: jest.fn(),
		emitData: (d: string) => handlers.data?.(d),
		emitExit: (code: number) => handlers.exit?.({ exitCode: code }),
	};
}

describe('killTerminalSession 收尾', () => {
	beforeEach(() => {
		jest.useFakeTimers();
		ptyMock.spawn.mockImplementation(() => makeFakePty());
	});

	afterEach(() => {
		jest.runOnlyPendingTimers();
		jest.useRealTimers();
	});

	it('kill 后不立即删表，退出冲刷后才清理', () => {
		const fake = makeFakePty();
		ptyMock.spawn.mockImplementation(() => fake);
		const session = createTerminalSession({ origin: 'agent' });
		expect(killTerminalSession(session.id)).toBe(true);
		// info kill 仅进入 closing：会话表项仍在，供退出前的残留输出写入
		expect(getTerminalSession(session.id)).not.toBeNull();
		expect(getTerminalSession(session.id)?.phase).toBe('closing');
		fake.emitData('late output\n');
		fake.emitExit(0);
		// info 退出后进入 exited：尾缓冲仍可读，UI 据此区分「已请求关闭」与「仍可操作」
		expect(getTerminalSession(session.id)?.phase).toBe('exited');
		expect(getTerminalBuffer(session.id)?.content).toContain('late output');
		// info 退出后先冲刷待广播输出，再按收尾计划延迟释放
		const plan = planTerminalTeardown('win32');
		jest.advanceTimersByTime(plan.outputDrainMs + 50);
		expect(getTerminalSession(session.id)).toBeNull();
	});

	it('退出事件缺失时按硬截止清理，避免会话表永久残留', () => {
		const fake = makeFakePty();
		ptyMock.spawn.mockImplementation(() => fake);
		const session = createTerminalSession({ origin: 'agent' });
		killTerminalSession(session.id);
		const plan = planTerminalTeardown('win32');
		jest.advanceTimersByTime(plan.forceKillDelayMs + plan.outputDrainMs + 50);
		expect(getTerminalSession(session.id)).toBeNull();
	});
});

describe('createTerminalSession 非交互环境注入', () => {
	beforeEach(() => {
		jest.useFakeTimers();
		ptyMock.spawn.mockReset();
		ptyMock.spawn.mockImplementation(() => makeFakePty());
	});

	afterEach(() => {
		jest.runOnlyPendingTimers();
		jest.useRealTimers();
	});

	it('agent 会话注入非交互默认值，显式 env 优先', () => {
		const fake = makeFakePty();
		ptyMock.spawn.mockImplementation(() => fake);
		const info = createTerminalSession({ origin: 'agent', env: { EDITOR: 'vim' } });
		const spawnOptions = ptyMock.spawn.mock.calls[0][2] as { env: Record<string, string> };
		expect(spawnOptions.env.PAGER).toBe('cat');
		expect(spawnOptions.env.GIT_TERMINAL_PROMPT).toBe('0');
		// info 显式传入的编辑器优先于非交互默认值
		expect(spawnOptions.env.EDITOR).toBe('vim');
		if (process.platform === 'win32') {
			expect(spawnOptions.env.GCM_INTERACTIVE).toBe('never');
		}
		killTerminalSession(info.id);
		fake.emitExit(0);
		jest.advanceTimersByTime(1000);
	});

	it('窗口会话保持继承环境，不注入分页器默认值', () => {
		createTerminalSession({ origin: 'window' });
		const spawnOptions = ptyMock.spawn.mock.calls[0][2] as { env: Record<string, string> };
		expect(spawnOptions.env.PAGER).toBe(process.env.PAGER);
	});
});

describe('一次性命令 detached 输出接管', () => {
	beforeEach(() => {
		jest.useFakeTimers();
		ptyMock.spawn.mockImplementation(() => makeFakePty());
	});

	afterEach(() => {
		jest.runOnlyPendingTimers();
		jest.useRealTimers();
	});

	it('命令退出后保留输出窗口，晚到的孤儿输出仍可读取', () => {
		const fake = makeFakePty();
		ptyMock.spawn.mockImplementation(() => fake);
		const info = startOneShotCommandSession({ command: 'echo hi' });
		fake.emitData('hi\n');
		fake.emitExit(0);
		expect(getTerminalSession(info.id)).not.toBeNull();
		// info 父 shell 退出后，残留子进程仍可能写入：detached 窗口内继续接管
		fake.emitData('orphan tail\n');
		expect(getTerminalBuffer(info.id)?.content).toContain('orphan tail');
		const plan = planTerminalTeardown('win32');
		jest.advanceTimersByTime(plan.detachedRetainMs + 50);
		expect(getTerminalSession(info.id)).toBeNull();
	});

	it('runOneShotCommand 退出即返回输出，会话输出窗口短暂保留', async () => {
		const fake = makeFakePty();
		ptyMock.spawn.mockImplementation(() => fake);
		const promise = runOneShotCommand({ command: 'echo hi', timeoutMs: 5000 });
		fake.emitData('hi\n');
		fake.emitExit(0);
		const result = await promise;
		expect(result.exitCode).toBe(0);
		expect(result.output).toContain('hi');
		expect(getTerminalSession(result.id)).not.toBeNull();
	});
});
