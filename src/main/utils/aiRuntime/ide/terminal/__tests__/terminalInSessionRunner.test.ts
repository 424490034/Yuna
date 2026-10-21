/**
 * terminalInSessionRunner 单测 — 会话内「执行命令并等待完成」内核。
 *
 * 覆盖：命令与探针按序写入、完成与非零退出码、探针回显不误判、退出码缺失硬错误、
 * ANSI 剥离、纯 cd 后读回目录、非 cd 不读回、PowerShell 退出码重置、未知 shell 降级、
 * 会话退出判定、写入失败快速失败、缓冲封顶、同会话串行排队与排队计数。
 */

import { createInSessionQueue, runInSession, type TerminalSessionAdapter } from '../terminalInSessionRunner';
import { buildCwdProbe, buildDoneProbe } from '../terminalCommandRunnerCore';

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
		exitCode: () => (alive ? null : 7),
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

/**
 * 构造「写入探针后才回显标记」的伪会话。
 * 标记必须由写入动作触发，否则测试无法证明探针确实被写入。
 */
function makeProbeEchoAdapter(shellFamily: 'posix' | 'powershell' | 'cmd' = 'posix') {
	const base = makeAdapter(shellFamily);
	const probe = buildDoneProbe(shellFamily, 'tk');
	const adapter: TerminalSessionAdapter = {
		...base.adapter,
		writeLine: (text: string) => {
			base.written.push(text);
			// info 探针写入后才回显完成标记（含用户命令的模拟输出）
			if (text === probe) {
				base.emit('hi\n');
				base.emit('__YUNA_DONE__:0:tk__\n');
			}
			return true;
		},
	};
	return { adapter, written: base.written, emit: base.emit, kill: base.kill };
}

describe('runInSession 会话内执行', () => {
	it('命令与探针按序写入，完成后返回输出与退出码', async () => {
		const fake = makeAdapter();
		const promise = runInSession(fake.adapter, 'echo hi', { timeoutMs: 1000, token: 'tk' });
		fake.emit('hi\n');
		fake.emit('__YUNA_DONE__:0:tk__\n');
		const result = await promise;
		expect(result.completed).toBe(true);
		expect(result.exitCode).toBe(0);
		expect(result.output).toContain('hi');
		expect(result.output).not.toContain('__YUNA_DONE__');
		// info 命令先写、探针后写
		expect(fake.written[0]).toBe('echo hi');
		expect(fake.written[1]).toBe(buildDoneProbe('posix', 'tk'));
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
		fake.emit(`${buildDoneProbe('posix', 'tk')}\n`);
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
		fake.emit('__YUNA_DONE__:0:tk__\n');
		const result = await promise;
		expect(result.output).toContain('red');
		expect(result.output).not.toContain('\u001b');
	});

	it('纯 cd 命令后读回工作目录（标记由探针写入触发）', async () => {
		const base = makeAdapter();
		const cwdProbe = buildCwdProbe('posix', 'tk');
		const adapter: TerminalSessionAdapter = {
			...base.adapter,
			writeLine: (text: string) => {
				base.written.push(text);
				// info 目录探针写入后才回显目录标记
				if (text === cwdProbe) {
					base.emit('__YUNA_CWD__:/tmp/work:tk__\n');
				}
				return true;
			},
		};
		const promise = runInSession(adapter, 'cd /tmp/work', { timeoutMs: 1000, token: 'tk' });
		base.emit('__YUNA_DONE__:0:tk__\n');
		const result = await promise;
		expect(result.cwd).toBe('/tmp/work');
		expect(result.cwdResolved).toBe(true);
		// info 目录探针确实被写入
		expect(base.written).toContain(cwdProbe);
	});

	it('探针写入后自动回显标记时判定完成（证明探针被写入）', async () => {
		const fake = makeProbeEchoAdapter();
		const result = await runInSession(fake.adapter, 'echo hi', { timeoutMs: 1000, token: 'tk' });
		expect(result.completed).toBe(true);
		expect(result.exitCode).toBe(0);
		expect(result.output).toContain('hi');
		expect(fake.written[0]).toBe('echo hi');
		expect(fake.written[1]).toBe(buildDoneProbe('posix', 'tk'));
	});

	it('非 cd 命令不触发工作目录读回', async () => {
		const fake = makeAdapter();
		const promise = runInSession(fake.adapter, 'echo hi', { timeoutMs: 1000, token: 'tk' });
		fake.emit('__YUNA_DONE__:0:tk__\n');
		const result = await promise;
		expect(result.cwd).toBeNull();
		expect(result.cwdResolved).toBe(false);
	});

	it('powershell 会话在用户命令前先重置退出码', async () => {
		const fake = makeAdapter('powershell');
		const promise = runInSession(fake.adapter, 'Get-ChildItem', { timeoutMs: 1000, token: 'tk' });
		fake.emit('__YUNA_DONE__:0:tk__\n');
		await promise;
		expect(fake.written[0]).toContain('LASTEXITCODE = 0');
		expect(fake.written[1]).toBe('Get-ChildItem');
	});

	it('未知 shell 族直接返回未完成', async () => {
		const fake = makeAdapter();
		fake.adapter.shellFamily = 'unknown';
		const result = await runInSession(fake.adapter, 'echo hi', { timeoutMs: 50, token: 'tk' });
		expect(result.completed).toBe(false);
	});

	it('会话在等待期间退出时判定为会话退出（非超时）并带出退出码', async () => {
		const fake = makeAdapter();
		const promise = runInSession(fake.adapter, 'exit 7', { timeoutMs: 5000, token: 'tk' });
		setTimeout(() => fake.kill(), 20);
		const result = await promise;
		expect(result.completed).toBe(false);
		expect(result.sessionExited).toBe(true);
		expect(result.timedOut).toBe(false);
		expect(result.exitCode).toBe(7);
	});

	it('写入失败时快速失败（不空等超时）', async () => {
		const fake = makeAdapter();
		fake.adapter.writeLine = () => false;
		const result = await runInSession(fake.adapter, 'echo hi', { timeoutMs: 5000, token: 'tk' });
		expect(result.completed).toBe(false);
		expect(result.output).toBe('');
	});

	it('用户命令回显保留在输出中（命令文本可能与输出内容相同，不按整串剔除）', async () => {
		const fake = makeAdapter();
		const promise = runInSession(fake.adapter, 'pwd', { timeoutMs: 1000, token: 'tk' });
		fake.emit('PS D:\\tmp> pwd\r\nD:\\tmp\r\n');
		fake.emit('__YUNA_DONE__:0:tk__\n');
		const result = await promise;
		expect(result.output).toContain('D:\\tmp');
	});

	it('输出缓冲超限时保留尾部', async () => {
		const fake = makeAdapter();
		const promise = runInSession(fake.adapter, 'big', { timeoutMs: 1000, token: 'tk', maxBufferBytes: 64 });
		fake.emit('x'.repeat(200));
		fake.emit('__YUNA_DONE__:0:tk__\n');
		const result = await promise;
		expect(result.output.length).toBeLessThanOrEqual(64);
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

	it('前一个任务失败不阻断后一个任务', async () => {
		const queue = createInSessionQueue();
		const failing = queue.run(async () => {
			throw new Error('boom');
		});
		const following = queue.run(async () => 'ok');
		await expect(failing).rejects.toThrow('boom');
		expect(await following).toBe('ok');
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
