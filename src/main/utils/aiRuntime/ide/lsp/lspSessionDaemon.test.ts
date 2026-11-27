/**
 * @jest-environment node
 */
// info 复用、隔离、TTL 与崩溃重建均在进程级守护器内完成，不依赖真实子进程
import { RequestType as RpcRequestType } from 'vscode-jsonrpc/node';
import type { NotificationType, RequestParam, RequestType } from 'vscode-jsonrpc/node';
import type { FileEvent } from 'vscode-languageserver-protocol';
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import { LspSessionDaemon } from './lspSessionDaemon';
import type { LspSessionContext, LspSessionHandle } from './lspSessionTypes';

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

/** 会话替身：记录停止与同步释放次数，可模拟崩溃与心跳能力 */
class FakeSession implements LspSessionHandle {
	/** 运行中标记 */
	running = true;
	/** 停止次数 */
	stops = 0;
	/** 同步释放次数 */
	syncDisposes = 0;
	/** 心跳次数 */
	keepAlives = 0;
	/** 收到的转发文件变更 */
	watchedChanges: FileEvent[] = [];
	/** 心跳能力（不具备时模拟无法控制的外部 server） */
	keepAlive?: () => void;

	/** 构造替身；支持心跳时挂载计数方法 */
	constructor(supportsKeepAlive = false) {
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

	/** 固定响应 */
	async request<P, R, E>(_type: RequestType<P, R, E>, _params: RequestParam<P>): Promise<R> {
		return null as R;
	}

	/** 忽略通知 */
	async notify<P>(_type: NotificationType<P>, _params: RequestParam<P>): Promise<void> {
		// 无需记录
	}

	/** 记录转发的文件变更（不参与协议活动判定） */
	async notifyWatchedFiles(changes: FileEvent[]): Promise<void> {
		this.watchedChanges.push(...changes);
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

/** 会话工厂替身 */
class SessionFactory {
	/** 创建的会话 */
	readonly created: FakeSession[] = [];
	/** 构造参数 */
	readonly calls: Array<{
		serverId: string;
		workspaceRoot: string;
		command: string;
		serverIdleTimeoutMs?: number;
	}> = [];
	/** 是否让替身具备心跳能力 */
	private readonly supportsKeepAlive: boolean;

	/** 构造工厂 */
	constructor(options: { keepAlive?: boolean } = {}) {
		this.supportsKeepAlive = options.keepAlive === true;
	}

	/** 会话构造器 */
	readonly start = async (
		serverId: string,
		config: ScopedLspServerConfig,
		workspaceRoot: string,
		context?: LspSessionContext
	): Promise<LspSessionHandle> => {
		this.calls.push({
			serverId,
			workspaceRoot,
			command: config.command,
			serverIdleTimeoutMs: context?.serverIdleTimeoutMs,
		});
		const session = new FakeSession(this.supportsKeepAlive);
		this.created.push(session);
		return session;
	};
}

/** 构造最小服务器配置 */
function mkConfig(command = 'x'): ScopedLspServerConfig {
	return { command, extensionToLanguage: { '.py': 'python' }, scope: 'builtin', source: 'builtin' };
}

/** 搭建守护器：注入可控时钟并关闭自动巡检 */
function setup(
	ttlMs = 1000,
	options: { keepAlive?: boolean; keepAliveIntervalMs?: number } = {}
): {
	daemon: LspSessionDaemon;
	factory: SessionFactory;
	advance: (ms: number) => void;
} {
	const factory = new SessionFactory({ keepAlive: options.keepAlive });
	let now = 10_000;
	const daemon = new LspSessionDaemon({
		startSession: factory.start,
		now: () => now,
		idleTtlMs: ttlMs,
		autoSweep: false,
		...(options.keepAliveIntervalMs !== undefined ? { keepAliveIntervalMs: options.keepAliveIntervalMs } : {}),
	});
	return {
		daemon,
		factory,
		advance: (ms: number) => {
			now += ms;
		},
	};
}

describe('LspSessionDaemon 会话复用', () => {
	it('同根同服务器同配置命中复用：只启动一次且返回同一会话', async () => {
		const { daemon, factory } = setup();
		const config = mkConfig();
		const first = await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		const second = await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		expect(factory.calls).toHaveLength(1);
		expect(second).toBe(first);
		await daemon.disposeAll();
	});

	it('配置变更、根不同、语言不同均隔离为独立会话', async () => {
		const { daemon, factory } = setup();
		const base = mkConfig('pyright');
		await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config: base });
		await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config: mkConfig('pyright-next') });
		await daemon.acquire({ workspaceRoot: '/ws2', serverId: 'py', config: base });
		await daemon.acquire({ workspaceRoot: '/ws', serverId: 'lint', config: base });
		expect(factory.calls).toHaveLength(4);
		expect(factory.calls.map((call) => call.command)).toEqual([
			'pyright',
			'pyright-next',
			'pyright',
			'pyright',
		]);
		await daemon.disposeAll();
	});

	it('并发获取同一键只启动一次', async () => {
		const { daemon, factory } = setup();
		const config = mkConfig();
		const [a, b] = await Promise.all([
			daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config }),
			daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config }),
		]);
		expect(factory.calls).toHaveLength(1);
		expect(a).toBe(b);
		await daemon.disposeAll();
	});
});

describe('LspSessionDaemon 空闲回收', () => {
	it('引用归零且超过 TTL 后回收会话，下次按需重建', async () => {
		const { daemon, factory, advance } = setup(1000);
		const config = mkConfig();
		const handle = await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		daemon.release({ workspaceRoot: '/ws', serverId: 'py', config });
		advance(999);
		await expect(daemon.sweep()).resolves.toBe(0);
		expect(handle!.isRunning()).toBe(true);
		advance(1);
		await expect(daemon.sweep()).resolves.toBe(1);
		expect(handle!.isRunning()).toBe(false);
		await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		expect(factory.calls).toHaveLength(2);
		await daemon.disposeAll();
	});

	it('仍有引用时 TTL 到点不回收', async () => {
		const { daemon, advance } = setup(1000);
		const config = mkConfig();
		const handle = await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		daemon.release({ workspaceRoot: '/ws', serverId: 'py', config });
		advance(5000);
		await expect(daemon.sweep()).resolves.toBe(0);
		expect(handle!.isRunning()).toBe(true);
		daemon.release({ workspaceRoot: '/ws', serverId: 'py', config });
		advance(1000);
		await expect(daemon.sweep()).resolves.toBe(1);
		expect(handle!.isRunning()).toBe(false);
		await daemon.disposeAll();
	});
});

describe('LspSessionDaemon 崩溃与释放', () => {
	it('会话崩溃后下次获取重建，不复用失效进程', async () => {
		const { daemon, factory } = setup();
		const config = mkConfig();
		const first = await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		factory.created[0]!.running = false;
		const second = await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		expect(factory.calls).toHaveLength(2);
		expect(second).not.toBe(first);
		expect(second?.isRunning()).toBe(true);
		await daemon.disposeAll();
	});

	it('disposeAll 释放全部会话并允许重建', async () => {
		const { daemon, factory } = setup();
		const config = mkConfig();
		await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		await daemon.acquire({ workspaceRoot: '/ws2', serverId: 'py', config });
		await daemon.disposeAll();
		expect(factory.created.every((session) => !session.isRunning())).toBe(true);
		await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		expect(factory.calls).toHaveLength(3);
		await daemon.disposeAll();
	});

	it('disposeRoot 只释放指定根，其他根保持可用', async () => {
		const { daemon, factory } = setup();
		const config = mkConfig();
		const kept = await daemon.acquire({ workspaceRoot: '/ws2', serverId: 'py', config });
		await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		await daemon.disposeRoot('/ws');
		expect(factory.created[0]!.isRunning()).toBe(true);
		expect(factory.created[1]!.isRunning()).toBe(false);
		expect((await daemon.acquire({ workspaceRoot: '/ws2', serverId: 'py', config }))).toBe(kept);
		expect(factory.calls).toHaveLength(2);
		await daemon.disposeAll();
	});

	it('进程退出同步释放会终止全部运行中会话', async () => {
		const { daemon, factory } = setup();
		const config = mkConfig();
		await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		daemon.disposeSync();
		expect(factory.created[0]!.syncDisposes).toBe(1);
		expect(factory.created[0]!.isRunning()).toBe(false);
		await daemon.disposeAll();
	});
});

describe('LspSessionDaemon TTL 对齐', () => {
	it('向会话下发晚于守护器 TTL 的子进程空闲阈值', async () => {
		const { daemon, factory } = setup(1000);
		const config = mkConfig();
		await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		expect(factory.calls[0]!.serverIdleTimeoutMs).toBeGreaterThan(1000);
		await daemon.disposeAll();
	});
});

describe('LspSessionDaemon 空闲心跳', () => {
	it('引用归零后立即并周期心跳，TTL 回收后停止', async () => {
		const { daemon, factory, advance } = setup(1000, { keepAlive: true, keepAliveIntervalMs: 20 });
		const config = mkConfig();
		const handle = await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		daemon.release({ workspaceRoot: '/ws', serverId: 'py', config });
		const session = factory.created[0]!;
		// info 释放瞬间立即心跳一次，避免会话在下次周期前自终止
		expect(session.keepAlives).toBe(1);
		await waitFor(() => session.keepAlives >= 3);
		expect(handle!.isRunning()).toBe(true);

		advance(1000);
		await expect(daemon.sweep()).resolves.toBe(1);
		expect(handle!.isRunning()).toBe(false);
		const frozen = session.keepAlives;
		await sleep(80);
		expect(session.keepAlives).toBe(frozen);
	});

	it('活跃会话超过心跳间隔无协议活动时补发心跳保活', async () => {
		const { daemon, factory, advance } = setup(60_000, { keepAlive: true, keepAliveIntervalMs: 20 });
		const config = mkConfig();
		const handle = await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		const session = factory.created[0]!;
		// info 获取会话本身不视为协议活动，未越过心跳间隔前不应补心跳
		expect(session.keepAlives).toBe(0);
		advance(20);
		await waitFor(() => session.keepAlives >= 2);
		expect(handle!.isRunning()).toBe(true);
		await daemon.disposeAll();
	});

	it('协议活动刷新后暂停补心跳，活动再次过期后恢复', async () => {
		const { daemon, factory, advance } = setup(60_000, { keepAlive: true, keepAliveIntervalMs: 20 });
		const config = mkConfig();
		const handle = await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		const session = factory.created[0]!;
		advance(20);
		// info 活跃期发起请求会刷新最近协议活动时间，定时器随即跳过补心跳
		await handle!.request(new RpcRequestType<null, null, void>('test/refresh'), null);
		const baseline = session.keepAlives;
		await sleep(50);
		expect(session.keepAlives).toBe(baseline);
		advance(20);
		await waitFor(() => session.keepAlives > baseline);
		await daemon.disposeAll();
	});

	it('转发的 watched-file 变更不计入协议活动', async () => {
		const { daemon, factory, advance } = setup(60_000, { keepAlive: true, keepAliveIntervalMs: 50 });
		const config = mkConfig();
		const handle = await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		const session = factory.created[0]!;
		advance(40);
		await handle!.notifyWatchedFiles?.([
			{ uri: 'file:///ws/a.ts', type: 2 },
		]);
		expect(session.watchedChanges).toHaveLength(1);
		advance(20);
		await waitFor(() => session.keepAlives >= 1);
		expect(handle!.isRunning()).toBe(true);
		await daemon.disposeAll();
	});

	it('disposeAll 停止活跃会话心跳并释放', async () => {
		const { daemon, factory, advance } = setup(60_000, { keepAlive: true, keepAliveIntervalMs: 20 });
		const config = mkConfig();
		await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		const session = factory.created[0]!;
		advance(20);
		await waitFor(() => session.keepAlives >= 2);
		await daemon.disposeAll();
		expect(session.isRunning()).toBe(false);
		const frozen = session.keepAlives;
		await sleep(60);
		expect(session.keepAlives).toBe(frozen);
	});

	it('无心跳能力的活跃会话不补心跳，崩溃后按需重建', async () => {
		const { daemon, factory } = setup(60_000);
		const config = mkConfig();
		await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		const session = factory.created[0]!;
		expect(session.keepAlive).toBeUndefined();
		await sleep(60);
		expect(session.isRunning()).toBe(true);
		session.running = false;
		const rebuilt = await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		expect(factory.calls).toHaveLength(2);
		expect(rebuilt?.isRunning()).toBe(true);
		await daemon.disposeAll();
	});

	it('子进程提前退出后按需重建，心跳不阻塞复用方', async () => {
		const { daemon, factory } = setup(1000, { keepAlive: true, keepAliveIntervalMs: 20 });
		const config = mkConfig();
		const first = await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		daemon.release({ workspaceRoot: '/ws', serverId: 'py', config });
		factory.created[0]!.running = false;
		const second = await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		expect(factory.calls).toHaveLength(2);
		expect(second).not.toBe(first);
		expect(second?.isRunning()).toBe(true);
		await daemon.disposeAll();
	});

	it('无法提供心跳的外部会话仍按崩溃重建兜底', async () => {
		const { daemon, factory } = setup(1000);
		const config = mkConfig();
		await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		daemon.release({ workspaceRoot: '/ws', serverId: 'py', config });
		factory.created[0]!.running = false;
		await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		expect(factory.calls).toHaveLength(2);
		await daemon.disposeAll();
	});

	it('disposeAll 停止心跳并释放会话', async () => {
		const { daemon, factory } = setup(1000, { keepAlive: true, keepAliveIntervalMs: 20 });
		const config = mkConfig();
		await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		daemon.release({ workspaceRoot: '/ws', serverId: 'py', config });
		const session = factory.created[0]!;
		await waitFor(() => session.keepAlives >= 2);
		await daemon.disposeAll();
		expect(session.isRunning()).toBe(false);
		const frozen = session.keepAlives;
		await sleep(80);
		expect(session.keepAlives).toBe(frozen);
	});

	it('disposeSync 停止心跳并同步释放会话', async () => {
		const { daemon, factory } = setup(1000, { keepAlive: true, keepAliveIntervalMs: 20 });
		const config = mkConfig();
		await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		daemon.release({ workspaceRoot: '/ws', serverId: 'py', config });
		const session = factory.created[0]!;
		await waitFor(() => session.keepAlives >= 2);
		daemon.disposeSync();
		expect(session.syncDisposes).toBe(1);
		expect(session.isRunning()).toBe(false);
		const frozen = session.keepAlives;
		await sleep(80);
		expect(session.keepAlives).toBe(frozen);
	});

	it('disposeServer 在配置变更时停止心跳并释放该服务器', async () => {
		const { daemon, factory } = setup(1000, { keepAlive: true, keepAliveIntervalMs: 20 });
		const config = mkConfig();
		await daemon.acquire({ workspaceRoot: '/ws', serverId: 'py', config });
		daemon.release({ workspaceRoot: '/ws', serverId: 'py', config });
		const session = factory.created[0]!;
		await waitFor(() => session.keepAlives >= 2);
		await daemon.disposeServer('/ws', 'py');
		expect(session.isRunning()).toBe(false);
		const frozen = session.keepAlives;
		await sleep(80);
		expect(session.keepAlives).toBe(frozen);
	});
});
