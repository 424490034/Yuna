/**
 * 终端会话服务端观察者通道测试。
 *
 * 通过 mock node-pty 驱动伪 pty：观察者收到输出增量、注销后不再收到、
 * 会话不存在时返回 null、工作目录可更新。
 */

// info mock node-pty：可控的伪 pty（手动推送数据与退出）
const ptyMock = { spawn: jest.fn() };
jest.mock('@lydell/node-pty', () => ({ spawn: (...args: unknown[]) => ptyMock.spawn(...args) }));

import { createTerminalSession, getTerminalSession, observeSession, setTerminalSessionCwd } from '../terminalSessionService';

/** 伪 pty 实例 */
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

describe('observeSession 服务端观察通道', () => {
	let fake: ReturnType<typeof makeFakePty>;

	beforeEach(() => {
		fake = makeFakePty();
		ptyMock.spawn.mockImplementation(() => fake);
	});

	it('观察者收到输出增量', () => {
		const session = createTerminalSession({ origin: 'agent' });
		const chunks: string[] = [];
		observeSession(session.id, (chunk) => chunks.push(chunk));
		fake.emitData('hello');
		expect(chunks).toEqual(['hello']);
	});

	it('注销后不再收到输出', () => {
		const session = createTerminalSession({ origin: 'agent' });
		const chunks: string[] = [];
		const dispose = observeSession(session.id, (chunk) => chunks.push(chunk));
		dispose?.();
		fake.emitData('ignored');
		expect(chunks).toEqual([]);
	});

	it('会话不存在时返回 null', () => {
		expect(observeSession('no-such-session', () => undefined)).toBeNull();
	});

	it('工作目录可更新并反映在会话信息里', () => {
		const session = createTerminalSession({ origin: 'agent' });
		expect(setTerminalSessionCwd(session.id, '/tmp/work')).toBe(true);
		expect(getTerminalSession(session.id)?.cwd).toBe('/tmp/work');
	});
});
