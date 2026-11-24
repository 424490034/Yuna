/**
 * @jest-environment node
 */
// info 长时复用 soak：在传输边界注入确定性会话，连续跑初始化/请求/心跳/空闲/复用/重启/崩溃/关闭
import { RequestType as RpcRequestType } from 'vscode-jsonrpc/node';
import type { NotificationType, RequestParam, RequestType } from 'vscode-jsonrpc/node';
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import { LspSessionDaemon } from './lspSessionDaemon';
import type { LspSessionContext, LspSessionHandle } from './lspSessionTypes';

/** 初始化请求类型（仅用于驱动传输层活动） */
const INIT_REQUEST = new RpcRequestType<Record<string, unknown>, null, void>('initialize');

/** 普通请求类型（模拟用户查询） */
const HOVER_REQUEST = new RpcRequestType<Record<string, unknown>, null, void>('textDocument/hover');

/** 延时指定毫秒 */
function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => {
		setTimeout(resolve, ms);
	});
}

/** 轮询等待条件成立，超时抛错 */
async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (predicate()) {
			return;
		}
		await sleep(10);
	}
	throw new Error('waitFor 超时');
}

/** 传输边界会话：记录请求、心跳与释放，可模拟崩溃 */
class SoakSession implements LspSessionHandle {
	/** 会话序号 */
	readonly id: number;
	/** 运行中标记 */
	running = true;
	/** 停止次数 */
	stops = 0;
	/** 同步释放次数 */
	syncDisposes = 0;
	/** 心跳次数 */
	keepAlives = 0;
	/** 初始化请求次数 */
	initializeCount = 0;
	/** 最近请求方法 */
	lastMethod = '';
	/** 心跳能力 */
	keepAlive?: () => void;

	/** 构造会话；按需挂载心跳计数 */
	constructor(id: number, supportsKeepAlive: boolean) {
		this.id = id;
		if (supportsKeepAlive) {
			this.keepAlive = () => {
				this.keepAlives += 1;
			};
		}
	}

	/** 会话是否可用 */
	isRunning(): boolean {
		return this.running;
	}

	/** 记录请求；已退出时按传输失败抛出 */
	async request<P, R, E>(type: RequestType<P, R, E>, _params: RequestParam<P>): Promise<R> {
		if (!this.running) {
			throw new Error('会话已退出');
		}
		this.lastMethod = type.method;
		if (type.method === 'initialize') {
			this.initializeCount += 1;
		}
		return null as R;
	}

	/** 忽略通知 */
	async notify<P>(_type: NotificationType<P>, _params: RequestParam<P>): Promise<void> {
		if (!this.running) {
			throw new Error('会话已退出');
		}
	}

	/** 关闭会话 */
	async stop(): Promise<void> {
		this.stops += 1;
		this.running = false;
	}

	/** 进程退出同步释放 */
	disposeSync(): void {
		this.syncDisposes += 1;
		this.running = false;
	}
}

/** 会话工厂：记录启动次数，支持延时与一次性失败 */
class SoakFactory {
	/** 创建的会话 */
	readonly created: SoakSession[] = [];
	/** 启动次数 */
	calls = 0;
	/** 是否让下一次启动失败 */
	failNext = false;
	/** 启动延时（毫秒） */
	delayMs = 0;
	/** 是否让会话具备心跳能力 */
	keepAlive = true;

	/** 会话构造器 */
	readonly start = async (
		_serverId: string,
		_config: ScopedLspServerConfig,
		_workspaceRoot: string,
		_context?: LspSessionContext
	): Promise<LspSessionHandle> => {
		this.calls += 1;
		if (this.delayMs > 0) {
			await sleep(this.delayMs);
		}
		if (this.failNext) {
			this.failNext = false;
			throw new Error('模拟启动失败');
		}
		const session = new SoakSession(this.created.length + 1, this.keepAlive);
		this.created.push(session);
		return session;
	};

	/** 当前仍存活的会话数 */
	runningCount(): number {
		return this.created.filter((session) => session.isRunning()).length;
	}
}

/** 构造最小服务器配置 */
function mkConfig(command = 'x'): ScopedLspServerConfig {
	return { command, extensionToLanguage: { '.py': 'python' }, scope: 'builtin', source: 'builtin' };
}

/** 搭建守护器：可控时钟、关闭自动巡检后手动 sweep */
function setup(options: { ttlMs?: number; keepAliveIntervalMs?: number; delayMs?: number } = {}): {
	daemon: LspSessionDaemon;
	factory: SoakFactory;
	advance: (ms: number) => void;
} {
	const factory = new SoakFactory();
	factory.delayMs = options.delayMs ?? 0;
	let now = 10_000;
	const daemon = new LspSessionDaemon({
		startSession: factory.start,
		now: () => now,
		idleTtlMs: options.ttlMs ?? 1000,
		autoSweep: false,
		keepAliveIntervalMs: options.keepAliveIntervalMs ?? 20,
	});
	return {
		daemon,
		factory,
		advance: (ms: number) => {
			now += ms;
		},
	};
}

describe('LspSessionDaemon 长时复用 soak', () => {
	it('多轮初始化/请求/复用/崩溃重建后同键始终只有一个活跃会话', async () => {
		const { daemon, factory } = setup();
		const config = mkConfig();

		const first = await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		expect(first).not.toBeNull();
		await first!.request(INIT_REQUEST, {});
		expect(factory.created[0]!.initializeCount).toBe(1);
		daemon.release({ workspaceRoot: '/ws', serverId: 'py', config });

		const cycles = 8;
		let crashes = 0;
		for (let index = 0; index < cycles; index += 1) {
			const handle = await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
			expect(handle).not.toBeNull();
			await handle!.request(HOVER_REQUEST, {});
			expect(handle!.isRunning()).toBe(true);
			expect(factory.runningCount()).toBe(1);
			daemon.release({ workspaceRoot: '/ws', serverId: 'py', config });

			// info 每四轮模拟一次传输崩溃，下一次获取必须重建且重新握手
			if (index % 4 === 3) {
				const crashed = factory.created.at(-1)!;
				crashed.running = false;
				const rebuilt = await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
				expect(rebuilt).not.toBeNull();
				expect(rebuilt).not.toBe(handle);
				const session = factory.created.at(-1)!;
				expect(session.id).not.toBe(crashed.id);
				expect(session.initializeCount).toBe(0);
				await rebuilt!.request(INIT_REQUEST, {});
				expect(session.initializeCount).toBe(1);
				expect(factory.runningCount()).toBe(1);
				daemon.release({ workspaceRoot: '/ws', serverId: 'py', config });
				crashes += 1;
			}
		}

		expect(factory.calls).toBe(1 + crashes);
		expect(factory.created[0]!.initializeCount).toBe(1);
		expect(factory.created.every((session) => session.stops <= 1)).toBe(true);
		expect(daemon.getStats()).toMatchObject({ entries: 1, starting: 0, keepAliveTimers: 1 });

		await daemon.disposeAll();
		expect(factory.runningCount()).toBe(0);
		expect(daemon.getStats()).toEqual({
			entries: 0,
			starting: 0,
			keepAliveTimers: 0,
			sweepRunning: false,
		});
	});

	it('空闲心跳在有引用时暂停、释放后恢复，TTL 回收与崩溃剔除都会清理计时器', async () => {
		const { daemon, factory, advance } = setup({ ttlMs: 1000, keepAliveIntervalMs: 20 });
		const config = mkConfig();

		const handle = await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		const session = factory.created[0]!;
		expect(session.keepAlives).toBe(0);
		daemon.release({ workspaceRoot: '/ws', serverId: 'py', config });
		expect(session.keepAlives).toBe(1);
		await waitFor(() => session.keepAlives >= 3);
		expect(handle!.isRunning()).toBe(true);

		advance(1000);
		await expect(daemon.sweep()).resolves.toBe(1);
		expect(handle!.isRunning()).toBe(false);
		expect(daemon.getStats()).toMatchObject({ entries: 0, keepAliveTimers: 0 });
		const frozen = session.keepAlives;
		await sleep(80);
		expect(session.keepAlives).toBe(frozen);

		// info 空闲会话在 TTL 之前崩溃时，下一次巡检应立即剔除并停止心跳，无需等待 TTL
		await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		const rebuilt = factory.created.at(-1)!;
		daemon.release({ workspaceRoot: '/ws', serverId: 'py', config });
		rebuilt.running = false;
		await expect(daemon.sweep()).resolves.toBe(1);
		expect(daemon.getStats()).toMatchObject({ entries: 0, keepAliveTimers: 0 });
		const crashedFrozen = rebuilt.keepAlives;
		await sleep(80);
		expect(rebuilt.keepAlives).toBe(crashedFrozen);
		expect(factory.calls).toBe(2);
	});

	it('并发获取撞上崩溃时只重建一次，不产生重复活跃会话或重复计时器', async () => {
		const { daemon, factory } = setup({ delayMs: 20 });
		const config = mkConfig();
		await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		daemon.release({ workspaceRoot: '/ws', serverId: 'py', config });
		factory.created[0]!.running = false;

		const handles = await Promise.all([
			daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config }),
			daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config }),
			daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config }),
			daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config }),
		]);
		expect(handles.every((handle) => handle === handles[0])).toBe(true);
		expect(factory.calls).toBe(2);
		expect(factory.runningCount()).toBe(1);
		expect(daemon.getStats()).toMatchObject({ entries: 1, starting: 0, keepAliveTimers: 1 });

		for (let index = 0; index < handles.length; index += 1) {
			daemon.release({ workspaceRoot: '/ws', serverId: 'py', config });
		}
		await daemon.disposeAll();
		expect(factory.runningCount()).toBe(0);
		expect(daemon.getStats()).toMatchObject({ entries: 0, keepAliveTimers: 0, sweepRunning: false });
	});

	it('重启与关闭工作区交错时只释放目标会话，其他会话继续复用', async () => {
		const { daemon, factory, advance } = setup({ ttlMs: 5000 });
		const config = mkConfig();

		const first = await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		const second = await daemon.acquire({ workspaceRoot: '/ws2', serverId: 'py', config });
		await daemon.disposeServer('/ws', 'py');
		expect(first!.isRunning()).toBe(false);
		expect(second!.isRunning()).toBe(true);
		expect(factory.runningCount()).toBe(1);

		const rebuilt = await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		expect(rebuilt).not.toBeNull();
		expect(rebuilt).not.toBe(first);
		expect(factory.runningCount()).toBe(2);
		await daemon.disposeRoot('/ws');
		expect(factory.runningCount()).toBe(1);
		daemon.release({ workspaceRoot: '/ws2', serverId: 'py', config });

		advance(5000);
		await expect(daemon.sweep()).resolves.toBe(1);
		expect(factory.runningCount()).toBe(0);
		await daemon.disposeAll();
		expect(daemon.getStats()).toMatchObject({ entries: 0, keepAliveTimers: 0, sweepRunning: false });
	});

	it('启动失败只返回空结果，失败隔离后仍可正常重建', async () => {
		const { daemon, factory } = setup();
		const config = mkConfig();
		factory.failNext = true;

		await expect(daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config })).resolves.toBeNull();
		expect(factory.runningCount()).toBe(0);
		expect(daemon.getStats()).toEqual({
			entries: 0,
			starting: 0,
			keepAliveTimers: 0,
			sweepRunning: false,
		});

		const recovered = await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		expect(recovered).not.toBeNull();
		expect(factory.calls).toBe(2);
		expect(factory.runningCount()).toBe(1);
		await daemon.disposeAll();
		expect(factory.runningCount()).toBe(0);
	});
});
