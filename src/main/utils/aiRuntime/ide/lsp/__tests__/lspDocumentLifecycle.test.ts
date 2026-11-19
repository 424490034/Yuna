/**
 * @jest-environment node
 */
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
	/** 已收到的请求 */
	readonly requests: Array<{ method: string; params: unknown }> = [];

	/** 会话是否可用 */
	isRunning(): boolean {
		return this.running;
	}

	/** 记录请求 */
	async request<P, R, E>(type: RequestType<P, R, E>, params: RequestParam<P>): Promise<R> {
		this.requests.push({ method: type.method, params });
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

/** 搭建管理器：注入磁盘读取与时钟 */
function setup(disk: DiskReadResult | (() => Promise<DiskReadResult>)): {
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
		readDiskText: async () => (typeof disk === 'function' ? disk() : disk),
	});
	return {
		manager,
		factory,
		advance: (ms: number) => {
			now += ms;
		},
	};
}

describe('LspSessionManager 空闲关闭', () => {
	it('空闲超过阈值后向归属会话发送 didClose 并清理状态', async () => {
		const { manager, factory, advance } = setup({ kind: 'text', text: 'a' });
		await manager.openDocument(URI, 'a');
		advance(5 * 60 * 1000 + 1);
		await expect(manager.closeIdleDocuments()).resolves.toEqual([URI]);
		const session = factory.created[0]!;
		expect(session.notifications.map((item) => item.method)).toEqual([
			'textDocument/didOpen',
			'textDocument/didClose',
		]);
		// info 已关闭文档不再参与变更同步
		await expect(manager.changeDocument(URI, 'b')).resolves.toBe(false);
	});

	it('阈值内的活跃文档保持打开', async () => {
		const { manager, factory, advance } = setup({ kind: 'text', text: 'a' });
		await manager.openDocument(URI, 'a');
		advance(1000);
		await expect(manager.closeIdleDocuments()).resolves.toEqual([]);
		expect(factory.created[0]!.notifications.map((item) => item.method)).toEqual(['textDocument/didOpen']);
	});

	it('在途磁盘写入的文档不被空闲关闭', async () => {
		const { manager, factory, advance } = setup({ kind: 'text', text: 'a' });
		await manager.openDocument(URI, 'a');
		manager.beginPendingDiskWrite(URI);
		advance(10 * 60 * 1000);
		await expect(manager.closeIdleDocuments()).resolves.toEqual([]);
		manager.endPendingDiskWrite(URI);
		await expect(manager.closeIdleDocuments()).resolves.toEqual([URI]);
		expect(factory.created[0]!.notifications.map((item) => item.method)).toEqual([
			'textDocument/didOpen',
			'textDocument/didClose',
		]);
	});
});

describe('LspSessionManager 磁盘对账', () => {
	it('磁盘文本变化时补发 didChange 并更新缓冲', async () => {
		let disk: DiskReadResult = { kind: 'text', text: 'a' };
		const { manager, factory } = setup(async () => disk);
		await manager.openDocument(URI, 'a');
		disk = { kind: 'text', text: 'b' };
		await expect(manager.reconcileDocumentFromDisk(URI, 'd:/work/a.py')).resolves.toBe('didChange');
		const change = factory.created[0]!.notifications[1]!.params as {
			textDocument: { version: number };
			contentChanges: Array<{ text: string }>;
		};
		expect(change.textDocument.version).toBe(2);
		expect(change.contentChanges).toEqual([{ text: 'b' }]);
	});

	it('磁盘删除时按开关关闭文档', async () => {
		const { manager, factory } = setup({ kind: 'missing' });
		await manager.openDocument(URI, 'a');
		await expect(
			manager.reconcileDocumentFromDisk(URI, 'd:/work/a.py', { closeOnMissing: true })
		).resolves.toBe('didClose');
		expect(factory.created[0]!.notifications.map((item) => item.method)).toEqual([
			'textDocument/didOpen',
			'textDocument/didClose',
		]);
		await manager.openDocument(URI, 'a');
		await expect(manager.reconcileDocumentFromDisk(URI, 'd:/work/a.py')).resolves.toBe('none');
	});

	it('文本一致或不可读时不投递', async () => {
		let disk: DiskReadResult = { kind: 'text', text: 'a' };
		const { manager, factory } = setup(async () => disk);
		await manager.openDocument(URI, 'a');
		await expect(manager.reconcileDocumentFromDisk(URI, 'd:/work/a.py')).resolves.toBe('none');
		disk = { kind: 'unreadable', error: 'EACCES' };
		await expect(manager.reconcileDocumentFromDisk(URI, 'd:/work/a.py')).resolves.toBe('none');
		expect(factory.created[0]!.notifications).toHaveLength(1);
	});
});
