import {
	closeTerminalSftpConnection,
	openTerminalSftpConnection,
	type TerminalSftpProfileSnapshot,
} from '../terminal/terminalSftpService';
import {
	closeAllSshUrlConnections,
	resolveSshUrlHomeDirectory,
	setSshUrlIdleCloseMsForTests,
	setSshUrlOperationTimeoutMsForTests,
	resetSshUrlConnectionManagerForTests,
	SshUrlOperationTimeoutError,
	withSshUrlConnection,
} from './ideSshUrlConnectionCore';

jest.mock('../terminal/terminalSftpService', () => ({
	openTerminalSftpConnection: jest.fn(),
	closeTerminalSftpConnection: jest.fn(async () => true),
	resolveTerminalSftpRealPath: jest.fn(),
	statTerminalSftpPath: jest.fn(),
	listTerminalSftpDirectory: jest.fn(),
	downloadTerminalSftpFile: jest.fn(),
	uploadTerminalSftpFile: jest.fn(),
}));

const mockedOpen = openTerminalSftpConnection as jest.Mock;
const mockedClose = closeTerminalSftpConnection as jest.Mock;

/** Profile 快照桩（复用键 = id） */
function snapshot(overrides: Partial<TerminalSftpProfileSnapshot> = {}): TerminalSftpProfileSnapshot {
	return {
		id: 'p1',
		name: 'prod',
		kind: 'ssh',
		sshHost: '10.0.0.1',
		sshPort: 22,
		sshUser: 'deploy',
		...overrides,
	};
}

/** 可注入延迟的等待 */
function delay(ms: number): Promise<void> {
	return new Promise((resolve) => {
		setTimeout(resolve, ms);
	});
}

describe('ssh:// 连接管理器', () => {
	beforeEach(async () => {
		jest.clearAllMocks();
		await resetSshUrlConnectionManagerForTests();
		mockedClose.mockResolvedValue(true);
		mockedOpen.mockResolvedValue({ ok: true, connectionId: 'c1', initialPath: '/home/deploy' });
	});

	afterEach(async () => {
		setSshUrlIdleCloseMsForTests();
		await resetSshUrlConnectionManagerForTests();
	});

	it('复用：同 Profile 连续操作共用一条连接（只建连一次，不逐次关闭）', async () => {
		const first = await withSshUrlConnection({
			snapshot: snapshot(),
			displayName: 'prod',
			run: async (connectionId) => `a:${connectionId}`,
		});
		const second = await withSshUrlConnection({
			snapshot: snapshot(),
			displayName: 'prod',
			run: async (connectionId) => `b:${connectionId}`,
		});
		expect(first).toBe('a:c1');
		expect(second).toBe('b:c1');
		expect(mockedOpen).toHaveBeenCalledTimes(1);
		expect(mockedClose).not.toHaveBeenCalled();
	});

	it('并发：在途操作共享同一次建连（打开去重）', async () => {
		const run = async (connectionId: string): Promise<string> => {
			await delay(15);
			return connectionId;
		};
		const results = await Promise.all([
			withSshUrlConnection({ snapshot: snapshot(), displayName: 'prod', run }),
			withSshUrlConnection({ snapshot: snapshot(), displayName: 'prod', run }),
		]);
		expect(results).toEqual(['c1', 'c1']);
		expect(mockedOpen).toHaveBeenCalledTimes(1);
	});

	it('失败重连：连接级错误丢弃复用连接并换新连接重试一次', async () => {
		mockedOpen
			.mockResolvedValueOnce({ ok: true, connectionId: 'c1', initialPath: '/home/deploy' })
			.mockResolvedValueOnce({ ok: true, connectionId: 'c2', initialPath: '/home/deploy' });
		let calls = 0;
		const result = await withSshUrlConnection({
			snapshot: snapshot(),
			displayName: 'prod',
			run: async (connectionId) => {
				calls += 1;
				if (calls === 1) {
					throw new Error('Connection closed by peer');
				}
				return connectionId;
			},
		});
		expect(result).toBe('c2');
		expect(calls).toBe(2);
		expect(mockedOpen).toHaveBeenCalledTimes(2);
		// info 失效连接被主动关闭归还池名额
		expect(mockedClose).toHaveBeenCalledWith('c1');
	});

	it('业务错误不重连：连接保留、只执行一次', async () => {
		let calls = 0;
		await expect(
			withSshUrlConnection({
				snapshot: snapshot(),
				displayName: 'prod',
				run: async () => {
					calls += 1;
					throw new Error('ssh://: /tmp/x exceeds the 1 MiB limit');
				},
			}),
		).rejects.toThrow(/1 MiB/);
		expect(calls).toBe(1);
		expect(mockedOpen).toHaveBeenCalledTimes(1);
		expect(mockedClose).not.toHaveBeenCalled();
		// info 连接仍在池内：下一次操作直接复用
		await withSshUrlConnection({ snapshot: snapshot(), displayName: 'prod', run: async () => 'ok' });
		expect(mockedOpen).toHaveBeenCalledTimes(1);
	});

	it('取消隔离：中止只失败本次调用，共享连接保留且并发操作继续成功', async () => {
		const controller = new AbortController();
		let releaseFirst: () => void = () => undefined;
		const pendingFirst = new Promise<void>((resolve) => {
			releaseFirst = resolve;
		});
		const first = withSshUrlConnection({
			snapshot: snapshot(),
			displayName: 'prod',
			signal: controller.signal,
			run: async () => {
				await pendingFirst;
				return 'first';
			},
		});
		// info 先让首个操作拿到连接，再发起同 Profile 的并发操作
		await delay(5);
		const second = withSshUrlConnection({
			snapshot: snapshot(),
			displayName: 'prod',
			run: async () => 'second',
		});
		await expect(second).resolves.toBe('second');
		controller.abort();
		await expect(first).rejects.toMatchObject({ name: 'AbortError' });
		releaseFirst();
		// info 中止不关闭共享连接：连接仍在池内，后续操作直接复用
		await withSshUrlConnection({ snapshot: snapshot(), displayName: 'prod', run: async () => 'third' });
		expect(mockedClose).not.toHaveBeenCalled();
		expect(mockedOpen).toHaveBeenCalledTimes(1);
	});

	it('单操作超时：仅本次调用失败，不关闭共享连接且后续复用', async () => {
		setSshUrlOperationTimeoutMsForTests(20);
		let releaseHang: () => void = () => undefined;
		const hang = new Promise<void>((resolve) => {
			releaseHang = resolve;
		});
		await expect(
			withSshUrlConnection({
				snapshot: snapshot(),
				displayName: 'prod',
				run: async () => {
					await hang;
					return 'late';
				},
			}),
		).rejects.toBeInstanceOf(SshUrlOperationTimeoutError);
		expect(mockedClose).not.toHaveBeenCalled();
		await expect(
			withSshUrlConnection({ snapshot: snapshot(), displayName: 'prod', run: async () => 'ok' }),
		).resolves.toBe('ok');
		expect(mockedOpen).toHaveBeenCalledTimes(1);
		releaseHang();
	});

	it('中止前置：signal 已中止时不建连直接拒绝', async () => {
		const controller = new AbortController();
		controller.abort();
		await expect(
			withSshUrlConnection({ snapshot: snapshot(), displayName: 'prod', signal: controller.signal, run: async () => 'x' }),
			// info 以中止错误透出（AbortError）
		).rejects.toMatchObject({ name: 'AbortError' });
		expect(mockedOpen).not.toHaveBeenCalled();
	});

	it('空闲超时：无在途操作超过阈值即关闭，下次操作重新建连', async () => {
		setSshUrlIdleCloseMsForTests(20);
		await withSshUrlConnection({ snapshot: snapshot(), displayName: 'prod', run: async () => 'x' });
		expect(mockedClose).not.toHaveBeenCalled();
		await delay(80);
		expect(mockedClose).toHaveBeenCalledTimes(1);
		await withSshUrlConnection({ snapshot: snapshot(), displayName: 'prod', run: async () => 'y' });
		expect(mockedOpen).toHaveBeenCalledTimes(2);
	});

	it('远端 HOME：取建连会话起始目录并按 Profile 缓存（两次解析只建连一次）', async () => {
		const first = await resolveSshUrlHomeDirectory({ snapshot: snapshot(), displayName: 'prod' });
		const second = await resolveSshUrlHomeDirectory({ snapshot: snapshot(), displayName: 'prod' });
		expect(first).toBe('/home/deploy');
		expect(second).toBe('/home/deploy');
		expect(mockedOpen).toHaveBeenCalledTimes(1);
	});

	it('远端 HOME：会话起始目录非法时报错不猜测', async () => {
		mockedOpen.mockResolvedValue({ ok: true, connectionId: 'c9', initialPath: 'not-absolute' });
		await expect(resolveSshUrlHomeDirectory({ snapshot: snapshot(), displayName: 'prod' })).rejects.toThrow(
			/did not return an absolute remote HOME/,
		);
	});

	it('复位：关闭全部复用连接并清空 HOME 缓存', async () => {
		await withSshUrlConnection({ snapshot: snapshot(), displayName: 'prod', run: async () => 'x' });
		await closeAllSshUrlConnections();
		expect(mockedClose).toHaveBeenCalledWith('c1');
		await expect(resolveSshUrlHomeDirectory({ snapshot: snapshot(), displayName: 'prod' })).resolves.toBe(
			'/home/deploy',
		);
		expect(mockedOpen).toHaveBeenCalledTimes(2);
	});

	it('进程退出钩子：首个连接安装、复位摘除（监听不跨用例累积）', async () => {
		const before = process.listenerCount('exit') + process.listenerCount('beforeExit');
		await withSshUrlConnection({ snapshot: snapshot(), displayName: 'prod', run: async () => 'x' });
		expect(process.listenerCount('exit') + process.listenerCount('beforeExit')).toBeGreaterThan(before);
		await resetSshUrlConnectionManagerForTests();
		expect(process.listenerCount('exit') + process.listenerCount('beforeExit')).toBe(before);
	});
});
