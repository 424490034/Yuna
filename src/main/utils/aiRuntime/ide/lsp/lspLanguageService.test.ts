/**
 * @jest-environment node
 */
// info 本模块加载协议包运行时常量，jsdom 下会命中 browser/ESM 条件解析失败
import path from 'node:path';
import type { NotificationType, RequestParam, RequestType } from 'vscode-jsonrpc/node';
import { pathToFileURL } from 'node:url';
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import { LspLanguageService } from './lspLanguageService';
import type { LspSessionHandle } from './lspSessionManager';

/** 会话替身：记录通知与请求，可模拟崩溃 */
class FakeSession implements LspSessionHandle {
	/** 运行中标记 */
	running = true;
	/** 已收到的通知 */
	readonly notifications: Array<{ method: string; params: unknown }> = [];
	/** 已收到的请求 */
	readonly requests: Array<{ method: string; params: unknown }> = [];
	/** 请求固定响应 */
	response: unknown = null;
	/** 请求响应工厂（优先于固定响应，可按入参区分响应） */
	responseFactory: ((params: unknown) => unknown) | null = null;

	/** 会话是否可用 */
	isRunning(): boolean {
		return this.running;
	}

	/** 记录请求并返回响应（工厂优先；超时后拒绝） */
	async request<P, R, E>(type: RequestType<P, R, E>, params: RequestParam<P>, timeoutMs?: number): Promise<R> {
		this.requests.push({ method: type.method, params });
		const produce = async (): Promise<R> =>
			(this.responseFactory ? this.responseFactory(params) : this.response) as R;
		if (!timeoutMs || timeoutMs <= 0) {
			return produce();
		}
		return new Promise<R>((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error(`${type.method} 超时`)), timeoutMs);
			produce().then(
				(value) => {
					clearTimeout(timer);
					resolve(value);
				},
				(error: unknown) => {
					clearTimeout(timer);
					reject(error);
				}
			);
		});
	}

	/** 记录通知 */
	async notify<P>(type: NotificationType<P>, params: RequestParam<P>): Promise<void> {
		this.notifications.push({ method: type.method, params });
	}

	/** 支持拉取诊断 */
	supportsPullDiagnostics(): boolean {
		return true;
	}

	/** 关闭会话 */
	async stop(): Promise<void> {
		this.running = false;
	}
}

/** 会话工厂替身 */
class SessionFactory {
	/** 构造调用次数 */
	calls = 0;
	/** 创建的会话 */
	readonly created: FakeSession[] = [];
	/** 需要启动失败的 serverId */
	readonly failServerIds = new Set<string>();
	/** 每次构造收到的配置 */
	readonly configs: ScopedLspServerConfig[] = [];

	/** 会话构造器 */
	readonly start = async (serverId: string, config: ScopedLspServerConfig): Promise<LspSessionHandle> => {
		this.calls += 1;
		this.configs.push(config);
		if (this.failServerIds.has(serverId)) {
			throw new Error('boom');
		}
		const session = new FakeSession();
		this.created.push(session);
		return session;
	};
}

/** 构造最小 server 配置 */
function mkServer(extensionToLanguage: Record<string, string>): ScopedLspServerConfig {
	return { command: 'x', extensionToLanguage, scope: 'downloaded', source: 'downloaded' };
}

/** 测试工作区根与文件路径 */
const ROOT = path.resolve('/ws/demo');
/** Python 文件绝对路径 */
const PY_FILE = path.join(ROOT, 'a.py');
/** 无归属的文本文件 */
const TXT_FILE = path.join(ROOT, 'notes.txt');

/** 搭建服务与替身工厂 */
function setup(servers: Record<string, ScopedLspServerConfig> = { py: mkServer({ '.py': 'python' }) }) {
	const factory = new SessionFactory();
	const service = new LspLanguageService({
		resolveServers: async () => servers,
		createSession: factory.start,
	});
	return { service, factory };
}

describe('LspLanguageService 文档同步', () => {
	it('命中归属时按 file uri 发送 didOpen', async () => {
		const { service, factory } = setup();
		await expect(service.openDocument(ROOT, PY_FILE, 'print(1)')).resolves.toBe(true);
		const uri = pathToFileURL(PY_FILE).toString();
		expect(factory.created[0]!.notifications).toEqual([
			{ method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'python', version: 1, text: 'print(1)' } } },
		]);
	});

	it('无归属文件静默跳过且不启动会话', async () => {
		const { service, factory } = setup();
		await expect(service.openDocument(ROOT, TXT_FILE, 'x')).resolves.toBe(false);
		expect(factory.calls).toBe(0);
	});

	it('变更与关闭按同一 uri 投递', async () => {
		const { service, factory } = setup();
		await service.openDocument(ROOT, PY_FILE, 'a');
		await expect(service.changeDocument(ROOT, PY_FILE, 'b')).resolves.toBe(true);
		await expect(service.closeDocument(ROOT, PY_FILE)).resolves.toBe(true);
		expect(factory.created[0]!.notifications.map((n) => n.method)).toEqual([
			'textDocument/didOpen',
			'textDocument/didChange',
			'textDocument/didClose',
		]);
	});
});

describe('LspLanguageService 语义查询', () => {
	it('completion 查询把 1 起始位置换算为 0 起始', async () => {
		const { service, factory } = setup();
		await service.query({ workspaceRoot: ROOT, filePath: PY_FILE, kind: 'completion', line: 3, character: 5 });
		const request = factory.created[0]!.requests[0]!;
		expect(request.method).toBe('textDocument/completion');
		expect(request.params).toEqual({
			textDocument: { uri: pathToFileURL(PY_FILE).toString() },
			position: { line: 2, character: 4 },
		});
	});

	it('hover / definition 查询复用位置参数', async () => {
		const { service, factory } = setup();
		await service.query({ workspaceRoot: ROOT, filePath: PY_FILE, kind: 'hover', line: 1, character: 1 });
		await service.query({ workspaceRoot: ROOT, filePath: PY_FILE, kind: 'definition', line: 1, character: 1 });
		expect(factory.created[0]!.requests.map((r) => r.method)).toEqual([
			'textDocument/hover',
			'textDocument/definition',
		]);
	});

	it('references 查询携带 includeDeclaration', async () => {
		const { service, factory } = setup();
		await service.query({ workspaceRoot: ROOT, filePath: PY_FILE, kind: 'references', line: 1, character: 1 });
		const request = factory.created[0]!.requests[0]!;
		expect(request.method).toBe('textDocument/references');
		expect((request.params as { context: unknown }).context).toEqual({ includeDeclaration: true });
	});

	it('codeAction 自动灯泡单请求，显式 source 菜单补取并合并', async () => {
		const { service, factory } = setup();
		await service.openDocument(ROOT, PY_FILE, 'a');
		const session = factory.created[0]!;
		const quickFix = { title: 'Quick Fix', kind: 'quickfix', command: { title: 'Quick Fix', command: 'quickfix' } };
		const organize = {
			title: 'Organize Imports',
			kind: 'source.organizeImports',
			command: { title: 'Organize Imports', command: 'organize' },
		};
		session.responseFactory = (params) => {
			const only = (params as { context?: { only?: string[] } }).context?.only;
			return only?.includes('source') ? [organize] : [quickFix];
		};
		const base = { workspaceRoot: ROOT, filePath: PY_FILE, kind: 'codeAction' as const, line: 1, character: 1 };
		await expect(service.query(base)).resolves.toEqual([quickFix]);
		expect(session.requests.filter((r) => r.method === 'textDocument/codeAction')).toHaveLength(1);
		session.requests.length = 0;
		await expect(service.query({ ...base, only: ['source'] })).resolves.toEqual([quickFix, organize]);
		const requests = session.requests.filter((r) => r.method === 'textDocument/codeAction');
		expect(requests).toHaveLength(2);
		expect(requests[0]!.params).toMatchObject({ context: { diagnostics: [] } });
		expect(requests[1]!.params).toMatchObject({ context: { only: ['source'] } });
	});

	it('codeAction 显式 only 时只请求一次', async () => {
		const { service, factory } = setup();
		await service.openDocument(ROOT, PY_FILE, 'a');
		const session = factory.created[0]!;
		session.responseFactory = () => [];
		await service.query({
			workspaceRoot: ROOT,
			filePath: PY_FILE,
			kind: 'codeAction',
			line: 1,
			character: 1,
			only: ['source.organizeImports'],
		});
		const requests = session.requests.filter((r) => r.method === 'textDocument/codeAction');
		expect(requests).toHaveLength(1);
		expect(requests[0]!.params).toMatchObject({ context: { only: ['source.organizeImports'] } });
	});

	it('formatting 查询不携带位置且带格式化选项', async () => {
		const { service, factory } = setup();
		await service.query({ workspaceRoot: ROOT, filePath: PY_FILE, kind: 'formatting', line: 1, character: 1 });
		expect(factory.created[0]!.requests[0]!.params).toEqual({
			textDocument: { uri: pathToFileURL(PY_FILE).toString() },
			options: { tabSize: 2, insertSpaces: true },
		});
	});

	it('无归属文件的查询返回 null 且不启动会话', async () => {
		const { service, factory } = setup();
		await expect(
			service.query({ workspaceRoot: ROOT, filePath: TXT_FILE, kind: 'completion', line: 1, character: 1 })
		).resolves.toBeNull();
		expect(factory.calls).toBe(0);
	});
});

describe('LspLanguageService 隔离与诊断', () => {
	it('不同工作区根各自独立会话', async () => {
		const { service, factory } = setup();
		const otherRoot = path.resolve('/ws/other');
		await service.openDocument(ROOT, PY_FILE, 'a');
		await service.openDocument(otherRoot, path.join(otherRoot, 'a.py'), 'b');
		expect(factory.calls).toBe(2);
	});

	it('诊断按绝对路径缓存并转发订阅者', () => {
		const { service } = setup();
		const seen: string[] = [];
		const off = service.onDiagnostics((id) => seen.push(id));
		const uri = pathToFileURL(PY_FILE).toString();
		service.ingestDiagnostics('py', { uri, diagnostics: [{ message: 'm', range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } } }] });
		expect(service.getDiagnostics(PY_FILE)).toHaveLength(1);
		expect(seen).toEqual(['py']);
		off();
		service.ingestDiagnostics('py', { uri, diagnostics: [] });
		expect(seen).toEqual(['py']);
		expect(service.getDiagnostics(PY_FILE)).toHaveLength(0);
	});

	it('invalidate 停止已有会话，再次查询可重建', async () => {
		const { service, factory } = setup();
		await service.openDocument(ROOT, PY_FILE, 'a');
		await service.invalidate();
		expect(factory.created[0]!.isRunning()).toBe(false);
		await service.openDocument(ROOT, PY_FILE, 'b');
		expect(factory.calls).toBe(2);
	});

	it('多服务器推送诊断按 server 分槽合并去重', () => {
		const servers = {
			py: mkServer({ '.py': 'python' }),
			lint: { ...mkServer({ '.py': 'python' }), isLinter: true },
		};
		const factory = new SessionFactory();
		const service = new LspLanguageService({ resolveServers: async () => servers, createSession: factory.start });
		const uri = pathToFileURL(PY_FILE).toString();
		const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };
		service.ingestDiagnostics('py', { uri, diagnostics: [{ message: 'm', range }] });
		service.ingestDiagnostics('lint', { uri, diagnostics: [{ message: 'm', range }] });
		expect(service.getDiagnostics(PY_FILE)).toHaveLength(1);
		service.ingestDiagnostics('lint', { uri, diagnostics: [{ message: 'other', range }] });
		expect(service.getDiagnostics(PY_FILE)).toHaveLength(2);
	});

	it('配置变更热重载保留打开文档并向新会话补发 didOpen', async () => {
		let servers: Record<string, ScopedLspServerConfig> = { py: { ...mkServer({ '.py': 'python' }), command: 'old' } };
		const factory = new SessionFactory();
		const service = new LspLanguageService({ resolveServers: async () => servers, createSession: factory.start });
		await service.openDocument(ROOT, PY_FILE, 'print(1)');
		servers = { py: { ...mkServer({ '.py': 'python' }), command: 'new' } };
		await service.reload();
		expect(factory.created[0]!.isRunning()).toBe(false);
		expect(factory.configs.at(-1)?.command).toBe('new');
		const replayed = factory.created.at(-1)!.notifications[0]!;
		expect(replayed.method).toBe('textDocument/didOpen');
		expect((replayed.params as { textDocument: { text: string } }).textDocument.text).toBe('print(1)');
	});

	it('新配置启动失败时回退旧配置', async () => {
		let servers: Record<string, ScopedLspServerConfig> = { py: { ...mkServer({ '.py': 'python' }), command: 'old' } };
		const factory = new SessionFactory();
		const service = new LspLanguageService({ resolveServers: async () => servers, createSession: factory.start });
		await service.openDocument(ROOT, PY_FILE, 'print(1)');
		factory.failServerIds.add('py');
		servers = { py: { ...mkServer({ '.py': 'python' }), command: 'new' } };
		await service.reload({ force: true });
		expect(factory.configs.map((config) => config.command)).toEqual(['old', 'new', 'old']);
		factory.failServerIds.clear();
		await service.openDocument(ROOT, PY_FILE, 'print(2)');
		expect(factory.configs.at(-1)?.command).toBe('old');
	});

	it('配置解析失败时保持旧会话运行', async () => {
		const factory = new SessionFactory();
		let failResolve = false;
		const service = new LspLanguageService({
			resolveServers: async () => {
				if (failResolve) {
					throw new Error('boom');
				}
				return { py: mkServer({ '.py': 'python' }) };
			},
			createSession: factory.start,
		});
		await service.openDocument(ROOT, PY_FILE, 'a');
		failResolve = true;
		await service.reload({ force: true });
		expect(factory.created[0]!.isRunning()).toBe(true);
		expect(factory.calls).toBe(1);
	});

	it('会话启动失败计入未报告，避免被判定为干净', async () => {
		const { service, factory } = setup();
		factory.failServerIds.add('py');
		await expect(service.pullDiagnostics(ROOT, PY_FILE)).resolves.toEqual({
			diagnostics: [],
			unreported: ['py'],
			unchanged: [],
			failed: [],
		});
	});

	it('拉取诊断对服务器取消请求进行重试', async () => {
		const factory = new SessionFactory();
		const service = new LspLanguageService({
			resolveServers: async () => ({ py: mkServer({ '.py': 'python' }) }),
			createSession: factory.start,
			pull: { delayMs: 0, retries: 1 },
		});
		await service.openDocument(ROOT, PY_FILE, 'a');
		const session = factory.created[0]!;
		let calls = 0;
		const diagnostic = {
			message: 'm',
			range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
		};
		session.responseFactory = () => {
			calls += 1;
			if (calls === 1) {
				throw Object.assign(new Error('cancelled'), { code: -32802 });
			}
			return { kind: 'full', items: [diagnostic] };
		};
		const result = await service.pullDiagnostics(ROOT, PY_FILE);
		expect(calls).toBe(2);
		expect(result.diagnostics).toEqual([diagnostic]);
	});

	it('跨轮拉取只返回新增诊断且无变化不重复', async () => {
		const factory = new SessionFactory();
		const service = new LspLanguageService({
			resolveServers: async () => ({ py: mkServer({ '.py': 'python' }) }),
			createSession: factory.start,
			pull: { timeoutMs: 100, retries: 0, delayMs: 0 },
		});
		await service.openDocument(ROOT, PY_FILE, 'a');
		const session = factory.created[0]!;
		const base = {
			range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
		};
		session.responseFactory = () => ({ kind: 'full', items: [{ ...base, message: 'a' }] });
		expect((await service.pullDiagnostics(ROOT, PY_FILE)).diagnostics.map((d) => d.message)).toEqual(['a']);
		expect((await service.pullDiagnostics(ROOT, PY_FILE)).diagnostics).toEqual([]);
		session.responseFactory = () => ({
			kind: 'full',
			items: [{ ...base, message: 'a' }, { ...base, message: 'b' }],
		});
		expect((await service.pullDiagnostics(ROOT, PY_FILE)).diagnostics.map((d) => d.message)).toEqual(['b']);
	});

	it('拉取诊断超时计入失败且不重试', async () => {
		const factory = new SessionFactory();
		const service = new LspLanguageService({
			resolveServers: async () => ({ py: mkServer({ '.py': 'python' }) }),
			createSession: factory.start,
			pull: { timeoutMs: 5, retries: 0, delayMs: 0 },
		});
		await service.openDocument(ROOT, PY_FILE, 'a');
		const session = factory.created[0]!;
		session.responseFactory = () => new Promise<unknown>(() => undefined);
		const result = await service.pullDiagnostics(ROOT, PY_FILE);
		expect(result.failed).toEqual(['py']);
	});

	it('stopAll 停止全部会话并清空诊断', async () => {
		const { service, factory } = setup();
		const uri = pathToFileURL(PY_FILE).toString();
		service.ingestDiagnostics('py', { uri, diagnostics: [{ message: 'm', range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } } }] });
		await service.openDocument(ROOT, PY_FILE, 'a');
		await service.stopAll();
		expect(factory.created[0]!.isRunning()).toBe(false);
		expect(service.getDiagnostics(PY_FILE)).toHaveLength(0);
	});
});
