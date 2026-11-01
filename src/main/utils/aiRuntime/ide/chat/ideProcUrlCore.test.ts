/**
 * proc:// handler 全量单测：列表三分支（任务/agent/服务）、streams 管道流读取、
 * 写路径（kill/stdin/mode）真实通道与精准拒绝、归属隔离、locate、会话 fail-closed。
 */
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
	IdeProcUrlHandler,
	setAsyncJobControlProvider,
	type AsyncJobControlProvider,
	type IdeAsyncJobView,
	type IdeProcAgentView,
	type IdeProcServiceView,
} from './ideProcUrlCore';
import { IdeJobStreamRecorder } from './asyncJobManagerCore';
import { parseInternalUrl } from './ideUrlParseCore';

/** 测试会话 */
const SESSION = { threadId: 't1' };

/** 构造任务视图 */
function job(partial: Partial<IdeAsyncJobView> & { id: string }): IdeAsyncJobView {
	return { title: partial.id, status: 'running', ...partial };
}

/** 构造服务视图 */
function service(partial: Partial<IdeProcServiceView> & { name: string }): IdeProcServiceView {
	return {
		state: 'running',
		startedAt: Date.now() - 5_000,
		persist: false,
		detached: false,
		statusText: `${partial.name} — running — up 5s`,
		...partial,
	};
}

/** 构造带全部分支数据的测试提供方 */
function makeProvider(overrides?: Partial<AsyncJobControlProvider>): AsyncJobControlProvider {
	const jobs = [
		job({ id: 'bg_1', title: 'npm test', status: 'running', startTime: Date.now() - 65_000, hasStreams: true }),
		job({
			id: 'bg_2',
			title: 'build',
			status: 'completed',
			resultText: 'build ok',
			startTime: Date.now() - 10_000,
			endTime: Date.now() - 2_000,
		}),
		job({ id: 'bg_3', title: 'lint', status: 'failed', errorText: 'eslint found 3 problems' }),
	];
	const agents: IdeProcAgentView[] = [
		{ id: 'ta-1', status: 'running', ageMs: 120_000, activity: '扫描 src/', completionPercent: 40 },
		{ id: 'ta-2', status: 'running', ageMs: 60_000, keepAlive: true },
	];
	const services = [
		service({ name: 'web', readyAt: Date.now() - 4_000, persist: true, exitCode: undefined }),
		service({ name: 'watcher', state: 'exited', exitCode: 1, detached: false, startedAt: Date.now() - 9_000 }),
	];
	const recorder = new IdeJobStreamRecorder();
	const stdoutId = recorder.add('command stdout', 'job output');
	recorder.append(stdoutId, Buffer.from('hello '));
	recorder.append(stdoutId, Buffer.from('world'));
	return {
		listJobs: (ownerId) => (ownerId === 't1' ? jobs : []),
		getJob: (id, ownerId) => (ownerId === 't1' ? jobs.find((j) => j.id === id) : undefined),
		killJob: (id, ownerId) => ownerId === 't1' && jobs.some((j) => j.id === id),
		listAgents: (ownerId) => (ownerId === 't1' ? agents : []),
		getAgent: (id, ownerId) => (ownerId === 't1' ? agents.find((a) => a.id === id) : undefined),
		listStreams: (id, ownerId) =>
			ownerId === 't1' && id === 'bg_1'
				? recorder.list().map((s) => ({
						index: s.id,
						open: s.open,
						totalBytes: s.total,
						producer: s.producer,
						consumer: s.consumer,
					}))
				: [],
		readStream: (id, index, ownerId) => {
			if (ownerId !== 't1' || id !== 'bg_1') return undefined;
			const chunk = recorder.read(index);
			return chunk ? { text: chunk.data.toString('utf8'), droppedBytes: chunk.start } : undefined;
		},
		services: {
			list: async () => ({ services }),
			find: async (name) => services.find((s) => s.name === name),
			send: async (name) => service({ name, statusText: `${name} — running — up 6s — stdin 已写入` }),
			mode: async (name, mode) =>
				service({ name, persist: mode !== 'session', detached: mode === 'detached', statusText: `${name} — running — mode=${mode}` }),
			stop: async (name) => service({ name, state: 'stopping', statusText: `${name} — stopping` }),
			logs: async (name) => `[log] ${name} started`,
			logPath: (name) => `/tmp/daemons/${name}/output.log`,
		},
		...overrides,
	};
}

describe('proc:// 列表三分支', () => {
	const handler = new IdeProcUrlHandler();

	afterEach(() => {
		setAsyncJobControlProvider(undefined);
	});

	it('裸列表含任务行（up 时长）、agent 行（进度后缀）、服务行与 isDirectory', async () => {
		setAsyncJobControlProvider(makeProvider());
		const resource = await handler.resolve(parseInternalUrl('proc://'), { session: SESSION });
		expect(resource.isDirectory).toBe(true);
		expect(resource.contentType).toBe('text/plain');
		expect(resource.content).toContain('proc://bg_1 [bash] running up 1m');
		expect(resource.content).toContain('npm test');
		expect(resource.content).toContain('proc://bg_2 [bash] completed in 8s');
		expect(resource.content).toContain('proc://ta-1 [task] running up 2m');
		expect(resource.content).toContain('扫描 src/');
		expect(resource.content).toContain('~40%');
		expect(resource.content).toContain('驻留等待下一批输入');
		expect(resource.content).toContain('web — running — up 5s');
	});

	it('裸列表 details.proc 携带结构化清单（jobs/agents/daemons）', async () => {
		setAsyncJobControlProvider(makeProvider());
		const resource = await handler.resolve(parseInternalUrl('proc://'), { session: SESSION });
		const details = resource.details?.proc as unknown as {
			jobs: IdeAsyncJobView[];
			agents: IdeProcAgentView[];
			daemons: IdeProcServiceView[];
		};
		expect(details.jobs.map((j) => j.id)).toEqual(['bg_1', 'bg_2', 'bg_3']);
		expect(details.agents.map((a) => a.id)).toEqual(['ta-1', 'ta-2']);
		expect(details.daemons.map((s) => s.name)).toEqual(['web', 'watcher']);
	});

	it('broker 故障行：服务面返回 error 时列表附带说明但不隐藏任务', async () => {
		setAsyncJobControlProvider(
			makeProvider({
				services: {
					list: async () => ({ services: [], error: 'broker down' }),
					find: async () => undefined,
					send: async () => {
						throw new Error('unused');
					},
					mode: async () => {
						throw new Error('unused');
					},
					stop: async () => {
						throw new Error('unused');
					},
					logs: async () => '',
					logPath: () => null,
				},
			}),
		);
		const resource = await handler.resolve(parseInternalUrl('proc://'), { session: SESSION });
		expect(resource.content).toContain('常驻服务不可用（守护进程）：broker down');
		expect(resource.content).toContain('proc://bg_1');
	});

	it('单任务：结果文本 / 错误文本 / 运行中 streams 指引', async () => {
		setAsyncJobControlProvider(makeProvider());
		const done = await handler.resolve(parseInternalUrl('proc://bg_2'), { session: SESSION });
		expect(done.content).toContain('build ok');
		expect(done.content).not.toContain('Error:');
		const failed = await handler.resolve(parseInternalUrl('proc://bg_3'), { session: SESSION });
		expect(failed.content).toContain('Error: eslint found 3 problems');
		const running = await handler.resolve(parseInternalUrl('proc://bg_1'), { session: SESSION });
		expect(running.content).toContain('proc://bg_1/streams');
	});

	it('单 agent：活动 + agent:// 转录指针', async () => {
		setAsyncJobControlProvider(makeProvider());
		const resource = await handler.resolve(parseInternalUrl('proc://ta-1'), { session: SESSION });
		expect(resource.content).toContain('[task] — running — 扫描 src/');
		expect(resource.content).toContain('agent://ta-1');
	});

	it('单服务：ready/persist/detached/exit 头 + 日志尾部', async () => {
		setAsyncJobControlProvider(makeProvider());
		const web = await handler.resolve(parseInternalUrl('proc://web'), { session: SESSION });
		expect(web.content).toContain('ready=true persist=true detached=false');
		expect(web.content).toContain('[log] web started');
		const watcher = await handler.resolve(parseInternalUrl('proc://watcher'), { session: SESSION });
		expect(watcher.content).toContain('exit=1');
	});

	it('任务与服务同名歧义报错', async () => {
		setAsyncJobControlProvider(
			makeProvider({
				services: {
					list: async () => ({ services: [service({ name: 'bg_1' })] }),
					find: async (name) => (name === 'bg_1' ? service({ name }) : undefined),
					send: async (name) => service({ name }),
					mode: async (name, mode) => service({ name, persist: mode !== 'session' }),
					stop: async (name) => service({ name }),
					logs: async () => '',
					logPath: () => null,
				},
			}),
		);
		await expect(
			handler.resolve(parseInternalUrl('proc://bg_1'), { session: SESSION }),
		).rejects.toThrow(/歧义/);
	});

	it('未找到目标报错；服务不可用时附带说明', async () => {
		setAsyncJobControlProvider(makeProvider());
		await expect(
			handler.resolve(parseInternalUrl('proc://nope'), { session: SESSION }),
		).rejects.toThrow(/未找到后台任务、agent 或服务/);
	});
});

describe('proc:// 会话与 URL 形态校验', () => {
	const handler = new IdeProcUrlHandler();

	afterEach(() => {
		setAsyncJobControlProvider(undefined);
	});

	it('resolve/write/locate 无会话 fail-closed 抛错', async () => {
		setAsyncJobControlProvider(makeProvider());
		await expect(handler.resolve(parseInternalUrl('proc://'))).rejects.toThrow(/需要工具会话/);
		await expect(handler.write(parseInternalUrl('proc://bg_1/kill'), '', {})).rejects.toThrow(
			/需要工具会话/,
		);
		await expect(handler.locate(parseInternalUrl('proc://web'), {})).rejects.toThrow(/需要工具会话/);
	});

	it('提供方未注入诚实报错', async () => {
		await expect(handler.resolve(parseInternalUrl('proc://'), { session: SESSION })).rejects.toThrow(
			/提供方未注入/,
		);
	});

	it('拒绝 search/hash 与未知路径；streams 缺 id 报错', async () => {
		setAsyncJobControlProvider(makeProvider());
		await expect(
			handler.resolve(parseInternalUrl('proc://bg_1?a=1'), { session: SESSION }),
		).rejects.toThrow(/可用形态/);
		await expect(
			handler.resolve(parseInternalUrl('proc://bg_1/stdin'), { session: SESSION }),
		).rejects.toThrow(/可用形态/);
		await expect(
			handler.resolve(parseInternalUrl('proc:///streams'), { session: SESSION }),
		).rejects.toThrow(/需要任务 id/);
	});
});

describe('proc:// streams 管道流', () => {
	const handler = new IdeProcUrlHandler();

	afterEach(() => {
		setAsyncJobControlProvider(undefined);
	});

	it('/streams 列举流；/streams/<n> 读取字节', async () => {
		setAsyncJobControlProvider(makeProvider());
		const list = await handler.resolve(parseInternalUrl('proc://bg_1/streams'), { session: SESSION });
		expect(list.isDirectory).toBe(true);
		expect(list.content).toContain('proc://bg_1/streams/0 open');
		expect(list.content).toContain('command stdout → job output');
		expect(list.content).toContain('11 字节');
		const read = await handler.resolve(parseInternalUrl('proc://bg_1/streams/0'), { session: SESSION });
		expect(read.content).toBe('hello world');
	});

	it('流序号未命中报错并给列表指引；无流任务报错', async () => {
		setAsyncJobControlProvider(makeProvider());
		await expect(
			handler.resolve(parseInternalUrl('proc://bg_1/streams/9'), { session: SESSION }),
		).rejects.toThrow(/流不存在/);
		await expect(
			handler.resolve(parseInternalUrl('proc://bg_2/streams'), { session: SESSION }),
		).rejects.toThrow(/没有管道流记录/);
	});

	it('streams 写被拒绝（只可读取）', async () => {
		setAsyncJobControlProvider(makeProvider());
		await expect(
			handler.write(parseInternalUrl('proc://bg_1/streams'), 'x', { session: SESSION }),
		).rejects.toThrow(/只可读取/);
	});

	it('记录器有界尾部保留：头部丢弃量透传给读取端', () => {
		const recorder = new IdeJobStreamRecorder(8);
		const id = recorder.add('stdout', 'out');
		recorder.append(id, Buffer.from('0123456789abcdef'));
		const chunk = recorder.read(id);
		expect(chunk?.start).toBe(8);
		expect(chunk?.data.toString('utf8')).toBe('89abcdef');
		expect(recorder.list()[0]?.total).toBe(16);
		// info 结算后 open=false
		recorder.closeAll();
		expect(recorder.list()[0]?.open).toBe(false);
	});
});

describe('proc:// 写路径', () => {
	const handler = new IdeProcUrlHandler();

	afterEach(() => {
		setAsyncJobControlProvider(undefined);
	});

	it('kill 任务成功；跨会话 kill 不可见（归属隔离 fail-closed）', async () => {
		setAsyncJobControlProvider(makeProvider());
		const ok = await handler.write(parseInternalUrl('proc://bg_1/kill'), '', { session: SESSION });
		expect((ok.content[0] as { text: string }).text).toContain('已终止任务 bg_1');
		// info 跨会话目标不可见即未找到（不得泄露其他会话的存在性）
		await expect(
			handler.write(parseInternalUrl('proc://bg_1/kill'), '', { session: { threadId: 't-other' } }),
		).rejects.toThrow(/未找到/);
	});

	it('kill agent 成功', async () => {
		let killed = '';
		setAsyncJobControlProvider(
			makeProvider({
				killAgent: (id) => {
					killed = id;
					return true;
				},
			}),
		);
		const result = await handler.write(parseInternalUrl('proc://ta-1/kill'), '', { session: SESSION });
		expect(killed).toBe('ta-1');
		expect((result.content[0] as { text: string }).text).toContain('已终止 agent ta-1');
	});

	it('kill 服务走守护进程停止', async () => {
		setAsyncJobControlProvider(makeProvider());
		const result = await handler.write(parseInternalUrl('proc://web/kill'), '', { session: SESSION });
		expect((result.content[0] as { text: string }).text).toContain('已停止');
		expect(result.details?.proc?.action).toBe('kill');
	});

	it('stdin 写服务成功（真实通道）；写任务被精准拒绝并引导', async () => {
		let sent = '';
		const base = makeProvider();
		setAsyncJobControlProvider({
			...base,
			services: {
				...base.services!,
				send: async (name, data) => {
					sent = `${name}:${data}`;
					return service({ name });
				},
			},
		});
		const result = await handler.write(parseInternalUrl('proc://web'), 'hello\n', { session: SESSION });
		expect(sent).toBe('web:hello\n');
		expect(result.details?.proc?.action).toBe('stdin');
		// info 进程内任务 stdin 拒绝（stdin/mode 仅常驻服务可用）
		await expect(
			handler.write(parseInternalUrl('proc://bg_1'), 'x', { session: SESSION }),
		).rejects.toThrow(/stdin 仅常驻服务可用|进程内任务/);
		// info agent 同样拒绝
		await expect(
			handler.write(parseInternalUrl('proc://ta-1'), 'x', { session: SESSION }),
		).rejects.toThrow(/进程内agent|stdin/);
	});

	it('mode 服务切换成功；非法模式值拒绝', async () => {
		setAsyncJobControlProvider(makeProvider());
		const result = await handler.write(parseInternalUrl('proc://web/mode'), 'persist', {
			session: SESSION,
		});
		expect((result.content[0] as { text: string }).text).toContain('mode=persist');
		await expect(
			handler.write(parseInternalUrl('proc://web/mode'), 'nope', { session: SESSION }),
		).rejects.toThrow(/persist、session 或 detached/);
		// info 任务 mode 拒绝并引导
		await expect(
			handler.write(parseInternalUrl('proc://bg_1/mode'), 'persist', { session: SESSION }),
		).rejects.toThrow(/仅常驻服务可用/);
	});

	it('裸写缺目标报错并给三种合法形态', async () => {
		setAsyncJobControlProvider(makeProvider());
		await expect(handler.write(parseInternalUrl('proc://'), 'x', { session: SESSION })).rejects.toThrow(
			/proc:\/\/<service>|proc:\/\/<id>\/kill/,
		);
	});

	it('未知目标 kill 报未找到', async () => {
		setAsyncJobControlProvider(makeProvider());
		await expect(
			handler.write(parseInternalUrl('proc://nope/kill'), '', { session: SESSION }),
		).rejects.toThrow(/未找到/);
	});
});

describe('proc:// locate', () => {
	const handler = new IdeProcUrlHandler();
	let root: string;

	beforeEach(() => {
		root = mkdtempSync(path.join(tmpdir(), 'proc-locate-'));
	});
	afterEach(() => {
		setAsyncJobControlProvider(undefined);
		rmSync(root, { recursive: true, force: true });
	});

	it('服务日志路径存在时返回；create 缺失也返回路径；任务/agent 返回 null', async () => {
		const logPath = path.join(root, 'web.log');
		mkdirSync(path.dirname(logPath), { recursive: true });
		writeFileSync(logPath, 'log', 'utf8');
		setAsyncJobControlProvider(
			makeProvider({
				services: {
					list: async () => ({ services: [] }),
					find: async () => undefined,
					send: async () => {
						throw new Error('unused');
					},
					mode: async () => {
						throw new Error('unused');
					},
					stop: async () => {
						throw new Error('unused');
					},
					logs: async () => '',
					logPath: (name) => (name === 'web' ? logPath : null),
				},
			}),
		);
		expect(await handler.locate(parseInternalUrl('proc://web'), { session: SESSION })).toBe(logPath);
		// info 文件不存在且无 create → null
		expect(await handler.locate(parseInternalUrl('proc://watcher'), { session: SESSION })).toBeNull();
		// info create 时缺失也返回路径
		expect(
			await handler.locate(parseInternalUrl('proc://web'), { session: SESSION }, { create: true }),
		).toBe(logPath);
		// info 任务/agent 无日志文件
		expect(await handler.locate(parseInternalUrl('proc://bg_1'), { session: SESSION })).toBeNull();
		expect(await handler.locate(parseInternalUrl('proc://ta-1'), { session: SESSION })).toBeNull();
		// info 写专用动作 locate null
		expect(await handler.locate(parseInternalUrl('proc://web/kill'), { session: SESSION })).toBeNull();
	});
});

describe('proc:// 服务控制面未接线', () => {
	const handler = new IdeProcUrlHandler();

	afterEach(() => {
		setAsyncJobControlProvider(undefined);
	});

	it('服务分支未接线时报未接线错误；stdin/mode 精确拒绝', async () => {
		// info 无 services 字段的最小提供方（装配缺服务面）
		setAsyncJobControlProvider({
			listJobs: () => [],
			getJob: () => undefined,
			killJob: () => false,
		});
		await expect(handler.resolve(parseInternalUrl('proc://web'), { session: SESSION })).rejects.toThrow(
			/未找到常驻服务|未找到后台任务/,
		);
		await expect(
			handler.write(parseInternalUrl('proc://web'), 'x', { session: SESSION }),
		).rejects.toThrow(/未找到常驻服务|未找到后台任务/);
	});
});
