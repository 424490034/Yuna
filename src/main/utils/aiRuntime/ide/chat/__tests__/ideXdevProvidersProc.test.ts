/**
 * proc:// 数据源适配器单测：归属隔离、agent 枚举/终止、管道流读取、
 * 常驻服务控制面门禁（能力关闭不接触守护进程）。
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
	createAsyncJobControlProvider,
	createServiceControl,
} from '../ideXdevProvidersCore';
import { IdeAsyncJobManagerCore, IdeJobStreamRecorder } from '../asyncJobManagerCore';
import { createSubAgentRegistry, type SubAgentTask } from '../subAgentCore';

/** 构造空转管理器（onDeliver 永不投递） */
function makeManager(): IdeAsyncJobManagerCore {
	return new IdeAsyncJobManagerCore({ onDeliver: async () => undefined });
}

/** 注册一个立即完成的任务 */
function registerSettled(
	manager: IdeAsyncJobManagerCore,
	threadId: string,
	label: string,
): { id: string } {
	const job = manager.register({
		threadId,
		label,
		run: async () => `${label}-done`,
	});
	if (!job) throw new Error('register failed');
	return job;
}

describe('createAsyncJobControlProvider 归属隔离', () => {
	it('listJobs/getJob/killJob 按 ownerId 过滤；跨线程不可见不可杀', async () => {
		const manager = makeManager();
		const mine = registerSettled(manager, 't1', 'cmd-a');
		registerSettled(manager, 't2', 'cmd-b');
		// info 等待任务结算（run 立即 resolve）
		await new Promise((r) => setTimeout(r, 10));
		const provider = createAsyncJobControlProvider(manager);
		expect(provider.listJobs('t1').map((j) => j.id)).toEqual([mine.id]);
		expect(provider.listJobs(undefined)).toEqual([]);
		expect(provider.getJob(mine.id, 't2')).toBeUndefined();
		expect(provider.getJob(mine.id, 't1')?.title).toBe('cmd-a');
		// info 跨线程 kill 拒绝；归属线程 kill 走 manager.cancel（已终态返回 false）
		expect(await provider.killJob(mine.id, 't2')).toBe(false);
	});
});

describe('createAsyncJobControlProvider agent 枚举/终止', () => {
	it('listAgents 只给归属线程活跃任务；killAgent 中止轮次并落终态', () => {
		const registry = createSubAgentRegistry();
		const task: SubAgentTask = registry.create('t1', '探索子代理');
		// info 注入可中止的 runtime 控制器（与 TaskStop 的 runtime 形状一致）
		let aborted = false;
		task.runtime = { controller: { abort: () => { aborted = true; } } as AbortController };
		const provider = createAsyncJobControlProvider(makeManager(), { subAgentRegistry: registry });
		const agents = provider.listAgents?.('t1') ?? [];
		expect(agents.map((a) => a.id)).toEqual([task.id]);
		expect(provider.listAgents?.('t2')).toEqual([]);
		expect(provider.getAgent?.(task.id, 't2')).toBeUndefined();
		expect(provider.getAgent?.(task.id, 't1')?.status).toBe('running');
		// info killAgent：中止信号触发 + 注册表终态
		expect(provider.killAgent?.(task.id, 't1')).toBe(true);
		expect(aborted).toBe(true);
		expect(registry.get(task.id)?.status).toBe('stopped');
		// info 已终态再 kill 返回 false
		expect(provider.killAgent?.(task.id, 't1')).toBe(false);
		// info 跨线程 kill 拒绝
		const other = registry.create('t2', '另一线程');
		expect(provider.killAgent?.(other.id, 't1')).toBe(false);
		expect(registry.get(other.id)?.status).toBe('running');
	});
});

describe('createAsyncJobControlProvider 管道流', () => {
	it('listStreams/readStream 读保留字节并归属过滤', async () => {
		const manager = makeManager();
		const recorder = new IdeJobStreamRecorder();
		const stdout = recorder.add('command stdout', 'job output');
		recorder.append(stdout, Buffer.from('line1\n'));
		const job = manager.register({
			threadId: 't1',
			label: 'streamed',
			streams: recorder,
			run: async () => 'done',
		});
		if (!job) throw new Error('register failed');
		await new Promise((r) => setTimeout(r, 10));
		const provider = createAsyncJobControlProvider(manager);
		const streams = provider.listStreams?.(job.id, 't1') ?? [];
		expect(streams).toHaveLength(1);
		expect(streams[0]).toMatchObject({ index: 0, open: false, producer: 'command stdout', totalBytes: 6 });
		expect(provider.readStream?.(job.id, 0, 't1')).toEqual({ text: 'line1\n', droppedBytes: 0 });
		// info 归属过滤：跨线程不可见
		expect(provider.listStreams?.(job.id, 't2')).toEqual([]);
		expect(provider.readStream?.(job.id, 0, 't2')).toBeUndefined();
		// info 无流任务返回空
		const bare = registerSettled(manager, 't1', 'bare');
		expect(provider.listStreams?.(bare.id, 't1')).toEqual([]);
	});
});

describe('createServiceControl 门禁', () => {
	let root: string;

	beforeEach(() => {
		root = mkdtempSync(path.join(tmpdir(), 'svc-ctl-'));
	});
	afterEach(() => {
		rmSync(root, { recursive: true, force: true });
	});

	it('workspaceRoot 缺省返回 undefined', () => {
		expect(createServiceControl(undefined)).toBeUndefined();
	});

	it('能力未启用时 list 静默空清单、logPath null（不接触守护进程）', async () => {
		const control = createServiceControl(root);
		expect(control).toBeDefined();
		// info 默认 agent.serviceChannelEnabled=false：list 静默空、find undefined、logPath null
		const listed = await control!.list();
		expect(listed).toEqual({ services: [] });
		expect(await control!.find('web')).toBeUndefined();
		expect(control!.logPath('web')).toBeNull();
		// info 写类操作给精准未启用错误
		await expect(control!.send('web', 'x')).rejects.toThrow(/常驻服务能力未启用/);
		await expect(control!.mode('web', 'persist')).rejects.toThrow(/常驻服务能力未启用/);
		await expect(control!.stop('web')).rejects.toThrow(/常驻服务能力未启用/);
		await expect(control!.logs('web')).rejects.toThrow(/常驻服务能力未启用/);
	});
});
