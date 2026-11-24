/**
 * @jest-environment node
 */
// info 复用、隔离、TTL 与崩溃重建均在进程级守护器内完成，不依赖真实子进程
import type { NotificationType, RequestParam, RequestType } from 'vscode-jsonrpc/node';
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import { LspSessionDaemon } from './lspSessionDaemon';
import type { LspSessionHandle } from './lspSessionTypes';

/** 会话替身：记录停止与同步释放次数，可模拟崩溃 */
class FakeSession implements LspSessionHandle {
	/** 运行中标记 */
	running = true;
	/** 停止次数 */
	stops = 0;
	/** 同步释放次数 */
	syncDisposes = 0;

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
	readonly calls: Array<{ serverId: string; workspaceRoot: string; command: string }> = [];

	/** 会话构造器 */
	readonly start = async (
		serverId: string,
		config: ScopedLspServerConfig,
		workspaceRoot: string
	): Promise<LspSessionHandle> => {
		this.calls.push({ serverId, workspaceRoot, command: config.command });
		const session = new FakeSession();
		this.created.push(session);
		return session;
	};
}

/** 构造最小服务器配置 */
function mkConfig(command = 'x'): ScopedLspServerConfig {
	return { command, extensionToLanguage: { '.py': 'python' }, scope: 'builtin', source: 'builtin' };
}

/** 搭建守护器：注入可控时钟并关闭自动巡检 */
function setup(ttlMs = 1000): {
	daemon: LspSessionDaemon;
	factory: SessionFactory;
	advance: (ms: number) => void;
} {
	const factory = new SessionFactory();
	let now = 10_000;
	const daemon = new LspSessionDaemon({
		startSession: factory.start,
		now: () => now,
		idleTtlMs: ttlMs,
		autoSweep: false,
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
