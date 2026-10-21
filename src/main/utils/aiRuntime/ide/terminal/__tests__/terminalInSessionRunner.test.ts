/**
 * terminalInSessionRunner 单测 — 会话内「执行命令并等待完成」内核。
 *
 * 覆盖：完成与非零退出码、探针回显不误判、退出码缺失硬错误、ANSI 剥离、
 * 纯 cd 后工作目录读回、非 cd 不读回、PowerShell 退出码重置、未知 shell 降级、
 * 同会话并发按序执行。
 */

import { createInSessionQueue, runInSession, type TerminalSessionAdapter } from '../terminalInSessionRunner';

/** 构造可控的伪会话适配器 */
function makeAdapter(shellFamily: 'posix' | 'powershell' | 'cmd' = 'posix') {
	let handler: ((chunk: string) => void) | null = null;
	const written: string[] = [];
	let alive = true;
	const adapter: TerminalSessionAdapter = {
		shellFamily,
		writeLine: (text: string) => {
			written.push(text);
			return true;
		},
		onOutput: (h) => {
			handler = h;
			return () => {
				handler = null;
			};
		},
		isAlive: () => alive,
	};
	return {
		adapter,
		written,
		emit: (chunk: string) => handler?.(chunk),
		kill: () => {
			alive = false;
		},
	};
}

/** posix 探针的完成标记 */
const DONE = '__YUNA_DONE__:0:tk__';
const CWD = '__YUNA_CWD__:/tmp/work:tk__';

describe('runInSession 会话内执行', () => {
	it('命令完成后返回输出与退出码', async () => {
		const fake = makeAdapter();
		const promise = runInSession(fake.adapter, 'echo hi', { timeoutMs: 1000, token: 'tk' });
		fake.emit('hi\n');
		fake.emit(`${DONE}\n`);
		const result = await promise;
		expect(result.completed).toBe(true);
		expect(result.exitCode).toBe(0);
		expect(result.output).toContain('hi');
		expect(result.output).not.toContain('__YUNA_DONE__');
	});

	it('非零退出码被解析且不误报成功', async () => {
		const fake = makeAdapter();
		const promise = runInSession(fake.adapter, 'exit 3', { timeoutMs: 1000, token: 'tk' });
		fake.emit('__YUNA_DONE__:3:tk__\n');
		const result = await promise;
		expect(result.completed).toBe(true);
		expect(result.exitCode).toBe(3);
	});

	it('探针回显但无完成标记时判定未完成', async () => {
		const fake = makeAdapter();
		const promise = runInSession(fake.adapter, 'echo hi', { timeoutMs: 1000, token: 'tk' });
		fake.emit("printf '__YUNA_DONE__:%s:%s__\\n' \"$?\" \"tk\"\n");
		const result = await promise;
		expect(result.completed).toBe(false);
		expect(result.timedOut).toBe(true);
		expect(result.missingExitCode).toBe(false);
	});

	it('标记在但退出码不可解析时判定为硬错误', async () => {
		const fake = makeAdapter();
		const promise = runInSession(fake.adapter, 'echo hi', { timeoutMs: 1000, token: 'tk' });
		fake.emit('__YUNA_DONE__:?:tk__\n');
		const result = await promise;
		expect(result.completed).toBe(false);
		expect(result.missingExitCode).toBe(true);
		expect(result.timedOut).toBe(false);
	});

	it('输出中的 ANSI 序列被剥离', async () => {
		const fake = makeAdapter();
		const promise = runInSession(fake.adapter, 'ls', { timeoutMs: 1000, token: 'tk' });
		fake.emit('\u001b[31mred\u001b[0m\n');
		fake.emit(`${DONE}\n`);
		const result = await promise;
		expect(result.output).toContain('red');
		expect(result.output).not.toContain('\u001b');
	});

	it('纯 cd 命令后读回工作目录并标记变化', async () => {
		const fake = makeAdapter();
		const promise = runInSession(fake.adapter, 'cd /tmp/work', { timeoutMs: 1000, token: 'tk' });
		fake.emit(`${DONE}\n`);
		fake.emit(`${CWD}\n`);
		const result = await promise;
		expect(result.cwd).toBe('/tmp/work');
		expect(result.cwdChanged).toBe(true);
	});

	it('非 cd 命令不触发工作目录读回', async () => {
		const fake = makeAdapter();
		const promise = runInSession(fake.adapter, 'echo hi', { timeoutMs: 1000, token: 'tk' });
		fake.emit(`${DONE}\n`);
		const result = await promise;
		expect(result.cwd).toBeNull();
		expect(result.cwdChanged).toBe(false);
	});

	it('powershell 会话在用户命令前先重置退出码', async () => {
		const fake = makeAdapter('powershell');
		const promise = runInSession(fake.adapter, 'Get-ChildItem', { timeoutMs: 1000, token: 'tk' });
		fake.emit('__YUNA_DONE__:0:tk__\n');
		await promise;
		expect(fake.written[0]).toContain('LASTEXITCODE = 0');
	});

	it('未知 shell 族直接返回未完成', async () => {
		const fake = makeAdapter();
		fake.adapter.shellFamily = 'unknown';
		const result = await runInSession(fake.adapter, 'echo hi', { timeoutMs: 50, token: 'tk' });
		expect(result.completed).toBe(false);
	});

	it('会话在等待期间退出时判定为会话退出（非超时）', async () => {
		const fake = makeAdapter();
		const promise = runInSession(fake.adapter, 'exit 7', { timeoutMs: 5000, token: 'tk' });
		setTimeout(() => fake.kill(), 20);
		const result = await promise;
		expect(result.completed).toBe(false);
		expect(result.sessionExited).toBe(true);
		expect(result.timedOut).toBe(false);
	});
});

describe('createInSessionQueue 同会话串行', () => {
	it('并发提交按序执行', async () => {
		const queue = createInSessionQueue();
		const order: string[] = [];
		const first = queue.run(async () => {
			await new Promise((r) => setTimeout(r, 20));
			order.push('a');
			return 'a';
		});
		const second = queue.run(async () => {
			order.push('b');
			return 'b';
		});
		expect(await first).toBe('a');
		expect(await second).toBe('b');
		expect(order).toEqual(['a', 'b']);
	});

	it('排队计数反映在途任务数', async () => {
		const queue = createInSessionQueue();
		expect(queue.pendingCount()).toBe(0);
		const running = queue.run(async () => {
			await new Promise((r) => setTimeout(r, 20));
			return 'x';
		});
		expect(queue.pendingCount()).toBe(1);
		await running;
		expect(queue.pendingCount()).toBe(0);
	});
});
