/**
 * @jest-environment node
 */
// info 复用链路面与真实入口一致：LspLanguageService → LspSessionManager → LspSessionPool → 守护器
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { NotificationType, RequestParam, RequestType } from 'vscode-jsonrpc/node';
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import { LspLanguageService } from './lspLanguageService';
import { LspSessionDaemon } from './lspSessionDaemon';
import type { LspSessionHandle } from './lspSessionTypes';

/** 会话替身：记录通知与请求，可模拟崩溃 */
class FakeSession implements LspSessionHandle {
	/** 运行中标记 */
	running = true;
	/** 已收到的通知 */
	readonly notifications: Array<{ method: string; params: unknown }> = [];
	/** 请求固定响应 */
	response: unknown = null;

	/** 会话是否可用 */
	isRunning(): boolean {
		return this.running;
	}

	/** 记录请求 */
	async request<P, R, E>(type: RequestType<P, R, E>, _params: RequestParam<P>): Promise<R> {
		void type;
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
}

/** 会话工厂替身 */
class SessionFactory {
	/** 创建的会话 */
	readonly created: FakeSession[] = [];
	/** 构造次数 */
	calls = 0;

	/** 会话构造器 */
	readonly start = async (): Promise<LspSessionHandle> => {
		this.calls += 1;
		const session = new FakeSession();
		this.created.push(session);
		return session;
	};
}

/** 构造最小 python 配置 */
function mkServer(command = 'x'): ScopedLspServerConfig {
	return { command, extensionToLanguage: { '.py': 'python' }, scope: 'builtin', source: 'builtin' };
}

/** 测试工作区根与文件 */
const ROOT = path.resolve('/ws/demo');
/** python 文件绝对路径 */
const PY_FILE = path.join(ROOT, 'a.py');

/** 搭建服务：注入可控时钟守护器，关闭自动巡检后手动 sweep */
function setup(initial: Record<string, ScopedLspServerConfig>): {
	service: LspLanguageService;
	factory: SessionFactory;
	daemon: LspSessionDaemon;
	advance: (ms: number) => void;
	setServers: (servers: Record<string, ScopedLspServerConfig>) => void;
} {
	const factory = new SessionFactory();
	let servers = initial;
	let now = 10_000;
	const daemon = new LspSessionDaemon({
		startSession: factory.start,
		now: () => now,
		idleTtlMs: 1000,
		autoSweep: false,
	});
	const service = new LspLanguageService({
		resolveServers: async () => servers,
		createSession: factory.start,
		sessionDaemon: daemon,
	});
	return {
		service,
		factory,
		daemon,
		advance: (ms: number) => {
			now += ms;
		},
		setServers: (next: Record<string, ScopedLspServerConfig>) => {
			servers = next;
		},
	};
}

describe('LSP 会话复用真实流程', () => {
	it('关闭文档后保留空闲会话，重新打开复用同一进程并补发 didOpen', async () => {
		const { service, factory } = setup({ py: mkServer() });
		await expect(service.openDocument(ROOT, PY_FILE, 'a')).resolves.toBe(true);
		await expect(service.closeDocument(ROOT, PY_FILE)).resolves.toBe(true);
		const session = factory.created[0]!;
		expect(session.isRunning()).toBe(true);
		await expect(service.openDocument(ROOT, PY_FILE, 'b')).resolves.toBe(true);
		expect(factory.calls).toBe(1);
		expect(factory.created[0]).toBe(session);
		const last = session.notifications.at(-1)!;
		expect(last.method).toBe('textDocument/didOpen');
		expect((last.params as { textDocument: { text: string } }).textDocument.text).toBe('b');
		await service.stopAll();
	});

	it('空闲超过 TTL 后回收进程，再次打开按需重建', async () => {
		const { service, factory, daemon, advance } = setup({ py: mkServer() });
		await service.openDocument(ROOT, PY_FILE, 'a');
		await service.closeDocument(ROOT, PY_FILE);
		advance(1000);
		await expect(daemon.sweep()).resolves.toBe(1);
		expect(factory.created[0]!.isRunning()).toBe(false);
		await expect(service.openDocument(ROOT, PY_FILE, 'b')).resolves.toBe(true);
		expect(factory.calls).toBe(2);
		await service.stopAll();
	});

	it('配置变更隔离：旧进程停止且新会话使用新配置', async () => {
		const { service, factory, setServers } = setup({ py: mkServer('old') });
		await service.openDocument(ROOT, PY_FILE, 'a');
		setServers({ py: mkServer('new') });
		await service.reload({ force: true });
		expect(factory.created[0]!.isRunning()).toBe(false);
		expect(factory.calls).toBe(2);
		expect(factory.created[1]!.isRunning()).toBe(true);
		await service.stopAll();
	});

	it('会话崩溃后下次打开重建并补发文档', async () => {
		const { service, factory } = setup({ py: mkServer() });
		await service.openDocument(ROOT, PY_FILE, 'a');
		factory.created[0]!.running = false;
		await expect(service.openDocument(ROOT, PY_FILE, 'b')).resolves.toBe(true);
		expect(factory.calls).toBe(2);
		expect(factory.created[1]!.notifications[0]?.method).toBe('textDocument/didOpen');
		await service.stopAll();
	});

	it('关闭工作区释放引用但保留空闲进程，重开工作区复用', async () => {
		const { service, factory } = setup({ py: mkServer() });
		await service.openDocument(ROOT, PY_FILE, 'a');
		await service.closeWorkspace(ROOT);
		expect(factory.created[0]!.isRunning()).toBe(true);
		await expect(service.openDocument(ROOT, PY_FILE, 'b')).resolves.toBe(true);
		expect(factory.calls).toBe(1);
		await service.stopAll();
	});

	it('stopAll 硬停会释放空闲进程，之后重建', async () => {
		const { service, factory } = setup({ py: mkServer() });
		await service.openDocument(ROOT, PY_FILE, 'a');
		await service.closeDocument(ROOT, PY_FILE);
		await service.stopAll();
		expect(factory.created[0]!.isRunning()).toBe(false);
		await expect(service.openDocument(ROOT, PY_FILE, 'b')).resolves.toBe(true);
		expect(factory.calls).toBe(2);
		await service.stopAll();
	});

	it('文件 uri 回放文本与重新打开一致', async () => {
		const { service, factory } = setup({ py: mkServer() });
		await service.openDocument(ROOT, PY_FILE, 'print(1)');
		await service.closeDocument(ROOT, PY_FILE);
		await service.openDocument(ROOT, PY_FILE, 'print(2)');
		const reopened = factory.created[0]!.notifications.at(-1)!;
		expect((reopened.params as { textDocument: { uri: string } }).textDocument.uri).toBe(
			pathToFileURL(PY_FILE).toString()
		);
		await service.stopAll();
	});
});
