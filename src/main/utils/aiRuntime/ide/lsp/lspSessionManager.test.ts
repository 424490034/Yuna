/**
 * @jest-environment node
 */
// info 用例经会话管理器间接加载协议包运行时常量，jsdom 会命中 browser/ESM 条件解析失败
import type { NotificationType, RequestParam, RequestType } from 'vscode-jsonrpc/node';
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import { LspSessionManager } from './lspSessionManager';
import type { LspSessionHandle } from './lspSessionManager';

/** 会话替身：记录收到的通知与请求，可模拟崩溃与启动失败 */
class FakeSession implements LspSessionHandle {
	/** 运行中标记（置 false 模拟崩溃） */
	running = true;
	/** 已收到的通知（按顺序） */
	readonly notifications: Array<{ method: string; params: unknown }> = [];
	/** 已收到的请求（按顺序） */
	readonly requests: Array<{ method: string; params: unknown }> = [];
	/** 请求固定返回值 */
	response: unknown = null;
	/** 已收到的外部文件变更 */
	readonly watchedChanges: unknown[][] = [];

	/** 会话是否仍可用 */
	isRunning(): boolean {
		return this.running;
	}

	/** 记录并返回固定响应 */
	async request<P, R, E>(type: RequestType<P, R, E>, params: RequestParam<P>): Promise<R> {
		this.requests.push({ method: type.method, params });
		return this.response as R;
	}

	/** 记录通知 */
	async notify<P>(type: NotificationType<P>, params: RequestParam<P>): Promise<void> {
		this.notifications.push({ method: type.method, params });
	}

	/** 关闭会话 */
	async stop(): Promise<void> {
		this.running = false;
	}

	/** 记录外部文件变更 */
	async notifyWatchedFiles(changes: unknown[]): Promise<void> {
		this.watchedChanges.push(changes);
	}
}

/** 构造最小可用的 server 配置 */
function mkServer(
	scope: ScopedLspServerConfig['scope'],
	extensionToLanguage: Record<string, string>
): ScopedLspServerConfig {
	return { command: 'x', extensionToLanguage, scope, source: scope };
}

/** 测试用文档 uri（Windows 盘符形态，与编辑器真实 uri 一致） */
const PY_URI = 'file:///d%3A/work/a.py';
/** 另一个语言的文档 uri */
const GO_URI = 'file:///d%3A/work/a.go';

/** 记录会话构造调用；可挂起与失败 */
class SessionFactory {
	/** 构造调用参数 */
	readonly calls: Array<{ serverId: string; config: ScopedLspServerConfig; workspaceRoot: string }> = [];
	/** 按 serverId 保存已创建的替身 */
	readonly created: FakeSession[] = [];
	/** 构造前必须完成的等待（模拟慢启动） */
	gate: Promise<void> | null = null;
	/** 需要失败的构造次数（递减） */
	failTimes = 0;

	/** 会话构造器（按调用次数消费 failures 与 gate） */
	readonly start = async (
		serverId: string,
		config: ScopedLspServerConfig,
		workspaceRoot: string
	): Promise<LspSessionHandle> => {
		this.calls.push({ serverId, config, workspaceRoot });
		if (this.gate) {
			await this.gate;
		}
		if (this.failTimes > 0) {
			this.failTimes -= 1;
			throw new Error('boom');
		}
		const session = new FakeSession();
		this.created.push(session);
		return session;
	};
}

/** 创建管理器并暴露替身工厂 */
function setup(
	servers: Record<string, ScopedLspServerConfig>,
	workspaceRoot = '/ws'
): { manager: LspSessionManager; factory: SessionFactory } {
	const factory = new SessionFactory();
	return { manager: new LspSessionManager({ servers, workspaceRoot, startSession: factory.start }), factory };
}

/** 取通知 params 的文本，便于断言 */
function notificationText(session: FakeSession, index: number): string {
	const params = session.notifications[index]!.params as { textDocument?: { text?: string } };
	return params.textDocument?.text ?? '';
}

describe('LspSessionManager 文档打开', () => {
	it('命中归属时启动会话并发送 didOpen（含 server 侧语言 id）', async () => {
		const servers = { py: mkServer('builtin', { '.py': 'python' }) };
		const { manager, factory } = setup(servers);
		await expect(manager.openDocument(PY_URI, 'print(1)')).resolves.toBe(true);
		expect(factory.calls).toEqual([{ serverId: 'py', config: servers.py, workspaceRoot: '/ws' }]);
		expect(factory.created[0]!.notifications).toEqual([
			{
				method: 'textDocument/didOpen',
				params: {
					textDocument: { uri: PY_URI, languageId: 'python', version: 1, text: 'print(1)' },
				},
			},
		]);
	});

	it('未命中归属时静默跳过且不启动任何会话', async () => {
		const servers = { py: mkServer('builtin', { '.py': 'python' }) };
		const { manager, factory } = setup(servers);
		await expect(manager.openDocument('file:///d%3A/work/notes.txt', 'x')).resolves.toBe(false);
		await expect(manager.openDocument('file:///d%3A/work/Dockerfile', 'x')).resolves.toBe(false);
		expect(factory.calls).toHaveLength(0);
	});

	it('重复打开同一文档按变更处理：版本递增且会话只启动一次', async () => {
		const servers = { py: mkServer('builtin', { '.py': 'python' }) };
		const { manager, factory } = setup(servers);
		await manager.openDocument(PY_URI, 'a');
		await manager.openDocument(PY_URI, 'ab');
		expect(factory.calls).toHaveLength(1);
		const session = factory.created[0]!;
		expect(session.notifications.map((n) => n.method)).toEqual([
			'textDocument/didOpen',
			'textDocument/didChange',
		]);
		const change = session.notifications[1]!.params as {
			textDocument: { uri: string; version: number };
			contentChanges: Array<{ text: string }>;
		};
		expect(change.textDocument).toEqual({ uri: PY_URI, version: 2 });
		expect(change.contentChanges).toEqual([{ text: 'ab' }]);
	});

	it('并发打开同一文档只启动一次会话（启动去重）', async () => {
		const servers = { py: mkServer('builtin', { '.py': 'python' }) };
		const { manager, factory } = setup(servers);
		let release = (): void => undefined;
		factory.gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		const first = manager.openDocument(PY_URI, 'a');
		const second = manager.openDocument(PY_URI, 'b');
		release();
		await expect(Promise.all([first, second])).resolves.toEqual([true, true]);
		expect(factory.calls).toHaveLength(1);
	});
});

describe('LspSessionManager 变更与关闭', () => {
	it('变更与关闭只投递到文档所属会话', async () => {
		const servers = { py: mkServer('builtin', { '.py': 'python' }) };
		const { manager, factory } = setup(servers);
		await manager.openDocument(PY_URI, 'a');
		await expect(manager.changeDocument(PY_URI, 'b')).resolves.toBe(true);
		await expect(manager.closeDocument(PY_URI)).resolves.toBe(true);
		const session = factory.created[0]!;
		expect(session.notifications.map((n) => n.method)).toEqual([
			'textDocument/didOpen',
			'textDocument/didChange',
			'textDocument/didClose',
		]);
		expect(session.notifications[2]!.params).toEqual({ textDocument: { uri: PY_URI } });
	});

	it('未打开文档的变更与关闭返回 false 且不启动会话', async () => {
		const servers = { py: mkServer('builtin', { '.py': 'python' }) };
		const { manager, factory } = setup(servers);
		await expect(manager.changeDocument(PY_URI, 'x')).resolves.toBe(false);
		await expect(manager.closeDocument(PY_URI)).resolves.toBe(false);
		expect(factory.calls).toHaveLength(0);
	});

	it('文档关闭后再次变更返回 false', async () => {
		const servers = { py: mkServer('builtin', { '.py': 'python' }) };
		const { manager } = setup(servers);
		await manager.openDocument(PY_URI, 'a');
		await manager.closeDocument(PY_URI);
		await expect(manager.changeDocument(PY_URI, 'b')).resolves.toBe(false);
	});
});

describe('LspSessionManager 会话隔离与失败处理', () => {
	it('不同扩展名路由到各自的会话', async () => {
		const servers = {
			py: mkServer('builtin', { '.py': 'python' }),
			go: mkServer('settings', { '.go': 'go' }),
		};
		const { manager, factory } = setup(servers);
		await manager.openDocument(PY_URI, 'a');
		await manager.openDocument(GO_URI, 'b');
		expect(factory.calls.map((c) => c.serverId)).toEqual(['py', 'go']);
		expect(factory.created[0]!.notifications).toHaveLength(1);
		expect(factory.created[1]!.notifications).toHaveLength(1);
	});

	it('会话崩溃后下次打开重建会话', async () => {
		const servers = { py: mkServer('builtin', { '.py': 'python' }) };
		const { manager, factory } = setup(servers);
		await manager.openDocument(PY_URI, 'a');
		factory.created[0]!.running = false;
		await expect(manager.openDocument(PY_URI, 'b')).resolves.toBe(true);
		expect(factory.calls).toHaveLength(2);
		expect(manager.isSessionRunning('py')).toBe(true);
		// info 重建后须先补发 didOpen 恢复文档，再投递本次变更
		const rebuilt = factory.created[1]!;
		expect(rebuilt.notifications.map((n) => n.method)).toEqual([
			'textDocument/didOpen',
			'textDocument/didChange',
		]);
		expect(notificationText(rebuilt, 0)).toBe('a');
		const change = rebuilt.notifications[1]!.params as {
			contentChanges: Array<{ text: string }>;
		};
		expect(change.contentChanges).toEqual([{ text: 'b' }]);
	});

	it('会话启动失败返回 false 且不抛出，下次请求可重试成功', async () => {
		const servers = { py: mkServer('builtin', { '.py': 'python' }) };
		const { manager, factory } = setup(servers);
		factory.failTimes = 1;
		await expect(manager.openDocument(PY_URI, 'a')).resolves.toBe(false);
		await expect(manager.openDocument(PY_URI, 'a')).resolves.toBe(true);
		expect(factory.calls).toHaveLength(2);
	});
});

describe('LspSessionManager 请求与整体停止', () => {
	it('未命中归属的请求返回 null 且不启动会话', async () => {
		const servers = { py: mkServer('builtin', { '.py': 'python' }) };
		const { manager, factory } = setup(servers);
		const type = { method: 'fake/req' } as unknown as RequestType<unknown, string, never>;
		await expect(manager.requestForDocument('file:///d%3A/work/a.txt', type, {})).resolves.toBeNull();
		expect(factory.calls).toHaveLength(0);
	});

	it('请求投递到正确会话并带回结果', async () => {
		const servers = { py: mkServer('builtin', { '.py': 'python' }) };
		const { manager, factory } = setup(servers);
		factory.created.length = 0;
		const type = { method: 'fake/req' } as unknown as RequestType<{ n: number }, string, never>;
		const promise = manager.requestForDocument(PY_URI, type, { n: 1 });
		const session = factory.created[0]!;
		session.response = 'ok';
		await expect(promise).resolves.toBe('ok');
		expect(session.requests).toEqual([{ method: 'fake/req', params: { n: 1 } }]);
	});

	it('主服务器与 linter 同时归属时文档同步投递双方，查询只发主服务器', async () => {
		const servers = {
			py: mkServer('builtin', { '.py': 'python' }),
			lint: { ...mkServer('dynamic', { '.py': 'python' }), isLinter: true },
		};
		const { manager, factory } = setup(servers);
		await manager.openDocument(PY_URI, 'a');
		expect(factory.calls.map((call) => call.serverId)).toEqual(['py', 'lint']);
		expect(factory.created.every((session) => session.notifications[0]?.method === 'textDocument/didOpen')).toBe(true);
		const type = { method: 'fake/req' } as unknown as RequestType<unknown, string, never>;
		await manager.requestForDocument(PY_URI, type, {});
		expect(factory.created[0]!.requests).toHaveLength(1);
		expect(factory.created[1]!.requests).toHaveLength(0);
		await manager.changeDocument(PY_URI, 'b');
		expect(factory.created[1]!.notifications.at(-1)?.method).toBe('textDocument/didChange');
	});

	it('会话启动失败回传 startupFailed 供上层计入未报告', async () => {
		const servers = { py: mkServer('builtin', { '.py': 'python' }) };
		const { manager, factory } = setup(servers);
		factory.failTimes = 1;
		const type = { method: 'fake/req' } as unknown as RequestType<unknown, unknown, never>;
		await expect(manager.requestEachForDocument(PY_URI, { type, params: {} })).resolves.toEqual([
			{ serverId: 'py', startupFailed: true },
		]);
	});

	it('外部文件变更投递到指定服务器会话', async () => {
		const servers = { py: mkServer('builtin', { '.py': 'python' }) };
		const { manager, factory } = setup(servers);
		await manager.openDocument(PY_URI, 'a');
		const changes = [{ uri: PY_URI, type: 2 as const }];
		await expect(manager.notifyWatchedFiles('py', changes)).resolves.toBe(true);
		expect(factory.created[0]!.watchedChanges).toEqual([changes]);
	});

	it('stopAll 关闭全部会话并清空文档状态，之后可再次开启', async () => {
		const servers = {
			py: mkServer('builtin', { '.py': 'python' }),
			go: mkServer('settings', { '.go': 'go' }),
		};
		const { manager, factory } = setup(servers);
		await manager.openDocument(PY_URI, 'a');
		await manager.openDocument(GO_URI, 'b');
		await manager.stopAll();
		expect(factory.created.every((s) => !s.isRunning())).toBe(true);
		expect(manager.isSessionRunning('py')).toBe(false);
		// info 关闭后重新打开须按新会话重新 didOpen（开关来回切换场景）
		await expect(manager.openDocument(PY_URI, 'c')).resolves.toBe(true);
		expect(factory.calls).toHaveLength(3);
		expect(notificationText(factory.created[2]!, 0)).toBe('c');
	});
});
