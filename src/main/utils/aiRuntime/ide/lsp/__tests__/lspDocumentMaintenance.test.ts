/**
 * @jest-environment node
 */
// info L4 周期对账：空闲关闭与磁盘对账由 unref 定时器驱动，不依赖下一次 open 或手工调用
import type { NotificationType, RequestParam, RequestType } from 'vscode-jsonrpc/node';
import type { ScopedLspServerConfig } from '../../plugins/pluginLspTypes';
import { LspSessionManager } from '../lspSessionManager';
import type { LspSessionHandle } from '../lspSessionManager';
import type { DiskReadResult } from '../lspDocumentLifecycle';

/** 会话替身：记录通知与请求 */
class FakeSession implements LspSessionHandle {
	/** 运行中标记 */
	running = true;
	/** 已收到的通知 */
	readonly notifications: Array<{ method: string; params: unknown }> = [];

	/** 会话是否可用 */
	isRunning(): boolean {
		return this.running;
	}

	/** 记录请求 */
	async request<P, R, E>(type: RequestType<P, R, E>, params: RequestParam<P>): Promise<R> {
		void type;
		void params;
		return null as R;
	}

	/** 记录通知 */
	async notify<P>(type: NotificationType<P>, params: RequestParam<P>): Promise<void> {
		this.notifications.push({ method: type.method, params });
	}

	/** 关闭会话 */
	async stop(): Promise<void> {
		this.running = false;
	}
}

/** 会话工厂替身 */
class SessionFactory {
	/** 创建的会话 */
	readonly created: FakeSession[] = [];

	/** 会话构造器 */
	readonly start = async (): Promise<LspSessionHandle> => {
		const session = new FakeSession();
		this.created.push(session);
		return session;
	};
}

/** 最小 python server 配置 */
const SERVERS: Record<string, ScopedLspServerConfig> = {
	py: { command: 'x', extensionToLanguage: { '.py': 'python' }, scope: 'builtin', source: 'builtin' },
};

/** 测试文档 uri */
const URI = 'file:///d%3A/work/a.py';

/** 搭建管理器：注入磁盘读取、时钟与巡检间隔 */
function setup(options: {
	disk: DiskReadResult | (() => Promise<DiskReadResult>);
	idleDocumentMs: number;
	documentMaintenanceIntervalMs?: number;
}): {
	manager: LspSessionManager;
	factory: SessionFactory;
	advance: (ms: number) => void;
} {
	const factory = new SessionFactory();
	let now = 1_000_000;
	const manager = new LspSessionManager({
		servers: SERVERS,
		workspaceRoot: '/ws',
		startSession: factory.start,
		now: () => now,
		readDiskText: async () => (typeof options.disk === 'function' ? options.disk() : options.disk),
		idleDocumentMs: options.idleDocumentMs,
		...(options.documentMaintenanceIntervalMs !== undefined
			? { documentMaintenanceIntervalMs: options.documentMaintenanceIntervalMs }
			: {}),
	});
	return {
		manager,
		factory,
		advance: (ms: number) => {
			now += ms;
		},
	};
}

describe('LspSessionManager 周期对账', () => {
	beforeEach(() => {
		jest.useFakeTimers();
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('定时器到点后空闲文档自动 didClose，无需再次 open 或手工调用', async () => {
		const { manager, factory, advance } = setup({
			disk: { kind: 'text', text: 'a' },
			idleDocumentMs: 5 * 60 * 1000,
			documentMaintenanceIntervalMs: 30_000,
		});
		await manager.openDocument(URI, 'a');
		advance(5 * 60 * 1000 + 1);

		await jest.advanceTimersByTimeAsync(30_000);

		expect(factory.created[0]!.notifications.map((item) => item.method)).toEqual([
			'textDocument/didOpen',
			'textDocument/didClose',
		]);
		await expect(manager.changeDocument(URI, 'b')).resolves.toBe(false);
		await manager.stopAll();
	});

	it('定时器到点后把磁盘外部改动补发为 didChange', async () => {
		let disk: DiskReadResult = { kind: 'text', text: 'a' };
		const { manager, factory } = setup({
			disk: async () => disk,
			idleDocumentMs: 60 * 60 * 1000,
			documentMaintenanceIntervalMs: 30_000,
		});
		await manager.openDocument(URI, 'a');
		disk = { kind: 'text', text: 'b' };

		await jest.advanceTimersByTimeAsync(30_000);

		const notifications = factory.created[0]!.notifications;
		expect(notifications.map((item) => item.method)).toEqual([
			'textDocument/didOpen',
			'textDocument/didChange',
		]);
		const change = notifications[1]!.params as {
			textDocument: { version: number };
			contentChanges: Array<{ text: string }>;
		};
		expect(change.textDocument.version).toBe(2);
		expect(change.contentChanges).toEqual([{ text: 'b' }]);
		await manager.stopAll();
	});

	it('stopAll 后定时器不再触发对账', async () => {
		let diskReads = 0;
		const { manager, factory } = setup({
			disk: async () => {
				diskReads += 1;
				return { kind: 'text', text: 'a' };
			},
			idleDocumentMs: 60 * 60 * 1000,
			documentMaintenanceIntervalMs: 30_000,
		});
		await manager.openDocument(URI, 'a');
		await manager.stopAll();
		const readsAfterStop = diskReads;

		await jest.advanceTimersByTimeAsync(120_000);

		expect(diskReads).toBe(readsAfterStop);
		expect(factory.created[0]!.notifications.map((item) => item.method)).toEqual([
			'textDocument/didOpen',
		]);
	});
});
