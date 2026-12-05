// info gh CLI 登录基础设施测试
// info 覆盖：startGhLogin 从 gh 输出提取设备码与 URL（spawn mock）、getGhAuthStatus 已登录/未登录解析（execFile mock）

import { startGhLogin, getGhAuthStatus } from '../auth';
import type { GhExecFn } from '../cli';

// info mock cli 模块：resolveGhCommand 返回固定命令，spawn/execFile 由用例注入
const mockSpawn = jest.fn();
const mockExecFile = jest.fn();

jest.mock('node:child_process', () => ({
	spawn: (...args: unknown[]) => mockSpawn(...args),
	execFile: (...args: unknown[]) => mockExecFile(...args),
}));

jest.mock('../cli', () => ({
	resolveGhCommand: () => 'gh-mock',
}));

// info 构造最小 spawn 返回替身（EventEmitter 形态 + stdout/stderr 管道）
function makeFakeChild() {
	const listeners = new Map<string, Array<(...args: unknown[]) => void>>();
	const child = {
		stdout: { on: (event: string, fn: (...args: unknown[]) => void) => listeners.set(`out:${event}`, [...(listeners.get(`out:${event}`) ?? []), fn]) },
		stderr: { on: (event: string, fn: (...args: unknown[]) => void) => listeners.set(`err:${event}`, [...(listeners.get(`err:${event}`) ?? []), fn]) },
		on: (event: string, fn: (...args: unknown[]) => void) => listeners.set(`child:${event}`, [...(listeners.get(`child:${event}`) ?? []), fn]),
		kill: jest.fn(),
	} as unknown as ReturnType<typeof import('node:child_process').spawn> & { kill: jest.Mock };
	const emit = (channel: 'out' | 'err' | 'child', event: string, ...args: unknown[]) => {
		for (const fn of listeners.get(`${channel}:${event}`) ?? []) fn(...args);
	};
	return { child, emit };
}

describe('startGhLogin', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it('从 gh 输出提取一次性码与验证 URL 并立即 resolve', async () => {
		const { child, emit } = makeFakeChild();
		mockSpawn.mockReturnValue(child);
		const pending = startGhLogin();
		// info 模拟 gh 异步输出（stderr：TTY 形态码行；stdout：URL 行）
		await Promise.resolve();
		emit('err', 'data', '! First copy your one-time code: 3F98-EB4F\n');
		emit('err', 'data', 'Open this URL to continue in your web browser: https://github.com/login/device\n');
		await expect(pending).resolves.toEqual({ code: '3F98-EB4F', url: 'https://github.com/login/device' });
		expect(mockSpawn).toHaveBeenCalledWith('gh-mock', ['auth', 'login', '-w'], expect.objectContaining({ shell: false }));
	});

	it('兼容 pipe 环境输出格式（gh 检测到剪贴板时自动复制）', async () => {
		const { child, emit } = makeFakeChild();
		mockSpawn.mockReturnValue(child);
		const pending = startGhLogin();
		await Promise.resolve();
		// info spawn pipe 且剪贴板可用时 gh 输出 One-time code (XXXX-YYYY) copied to clipboard
		emit('err', 'data', '\n! One-time code (2720-7D74) copied to clipboard\n');
		emit('err', 'data', 'Open this URL to continue in your web browser: https://github.com/login/device\n');
		await expect(pending).resolves.toEqual({ code: '2720-7D74', url: 'https://github.com/login/device' });
	});

	it('spawn 报错时 reject', async () => {
		const { child, emit } = makeFakeChild();
		mockSpawn.mockReturnValue(child);
		const pending = startGhLogin();
		await Promise.resolve();
		emit('child', 'error', new Error('ENOENT'));
		await expect(pending).rejects.toThrow('ENOENT');
	});
});

describe('getGhAuthStatus', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it('退出码 0 且输出含 account 时返回已登录与用户名', async () => {
		mockExecFile.mockImplementationOnce(
			(_cmd: string, _args: readonly string[], _opts: unknown, cb: (e: null, o: string, s: string) => void) => {
				cb(null, 'github.com\n  ✓ Logged in to github.com account octocat (keyring)\n', '');
				return undefined;
			},
		);
		await expect(getGhAuthStatus()).resolves.toEqual({ loggedIn: true, user: 'octocat' });
	});

	it('非零退出码返回未登录', async () => {
		const err = new Error('not logged in') as NodeJS.ErrnoException;
		(err as unknown as { code: number }).code = 1;
		mockExecFile.mockImplementationOnce(
			(_cmd: string, _args: readonly string[], _opts: unknown, cb: (e: Error, o: string, s: string) => void) => {
				cb(err, '', 'You are not logged into any GitHub hosts.');
				return undefined;
			},
		);
		await expect(getGhAuthStatus()).resolves.toEqual({ loggedIn: false, user: '' });
	});

	it('已登录输出缺 account 词时用户名回退空串', async () => {
		const execFn: undefined = undefined;
		void execFn as unknown as GhExecFn;
		mockExecFile.mockImplementationOnce(
			(_cmd: string, _args: readonly string[], _opts: unknown, cb: (e: null, o: string, s: string) => void) => {
				cb(null, 'logged in', '');
				return undefined;
			},
		);
		await expect(getGhAuthStatus()).resolves.toEqual({ loggedIn: true, user: '' });
	});
});
