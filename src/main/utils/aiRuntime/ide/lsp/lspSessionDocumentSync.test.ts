/**
 * @jest-environment node
 */
/**
 * lspSessionDocumentSync 单测：打开前的变更并入 didOpen、didOpen 未落地时变更补发打开、
 * 就绪后按版本递增串行投递、打开失败返回 false、关闭等待在途变更。
 */
import type { ScopedLspServerConfig } from '../plugins/pluginLspTypes';
import { LspDocumentState } from './lspDocumentState';
import type { RoutedLspServer } from './lspDocumentRouting';
import type { LspSessionHandle } from './lspSessionTypes';
import type { LspSessionPool } from './lspSessionPool';
import {
	changeSessionDocument,
	closeSessionDocument,
	openSessionDocument,
} from './lspSessionDocumentSync';
import type { LspDocumentNotifier, LspDocumentSyncHost } from './lspSessionDocumentSync';

/** 文档 uri */
const URI = 'file:///workspace/a.py';

/** 可手动完成的延迟对象 */
function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((done) => {
		resolve = done;
	});
	return { promise, resolve };
}

/** 等待微任务与定时器队列清空 */
async function tick(): Promise<void> {
	await new Promise((done) => setTimeout(done, 0));
}

/** 通知记录 */
interface NotificationRecord {
	/** server 标识 */
	serverId: string;
	/** 通知方法名 */
	method: string;
	/** 通知参数 */
	params: unknown;
}

/** 路由样例 */
const ROUTE: RoutedLspServer = {
	serverId: 'pyright',
	config: { extensionToLanguage: { '.py': 'python' } } as unknown as ScopedLspServerConfig,
	languageId: 'python',
	isLinter: false,
};

/** 构造测试宿主 */
function createHost(ensure: (serverId: string) => Promise<LspSessionHandle | null>) {
	const state = new LspDocumentState();
	const notifications: NotificationRecord[] = [];
	const sessions = new Map<string, LspSessionHandle>();
	const ensureSession = jest.fn(async (serverId: string) => {
		const session = await ensure(serverId);
		if (session) {
			sessions.set(serverId, session);
		}
		return session;
	});
	const pool = {
		ensureSession,
		getSession: (serverId: string) => sessions.get(serverId),
	} as unknown as LspSessionPool;
	const notify = jest.fn(async (session: LspSessionHandle, type: { method: string }, params: unknown) => {
		notifications.push({ serverId: (session as unknown as { id: string }).id, method: type.method, params });
		return true;
	}) as unknown as LspDocumentNotifier;
	const host: LspDocumentSyncHost = {
		state,
		pool,
		routesFor: (uri) => (uri === URI ? [ROUTE] : []),
		notify,
	};
	/** 登记一个运行中的会话 */
	const useSession = (serverId = ROUTE.serverId): LspSessionHandle => {
		const session = { id: serverId, isRunning: () => true } as unknown as LspSessionHandle;
		sessions.set(serverId, session);
		return session;
	};
	return { state, notifications, ensureSession, host, useSession };
}

describe('openSessionDocument 初始化期间', () => {
	it('初始化期间的变更并入同一次 didOpen（只补发最新正文，不提前 didChange）', async () => {
		const gate = deferred<LspSessionHandle | null>();
		const harness = createHost(() => gate.promise);
		const session = harness.useSession();

		const opening = openSessionDocument(harness.host, URI, 'v0');
		await changeSessionDocument(harness.host, URI, 'v1');
		gate.resolve(session);
		await expect(opening).resolves.toBe(true);
		await tick();

		expect(harness.notifications).toHaveLength(1);
		expect(harness.notifications[0]).toMatchObject({ method: 'textDocument/didOpen' });
		expect(harness.notifications[0]!.params).toMatchObject({
			textDocument: { uri: URI, languageId: 'python', version: 2, text: 'v1' },
		});
	});

	it('打开失败返回 false 且不投递任何通知', async () => {
		const harness = createHost(async () => null);
		await expect(openSessionDocument(harness.host, URI, 'v0')).resolves.toBe(false);
		expect(harness.notifications).toHaveLength(0);
	});
});

describe('changeSessionDocument 投递', () => {
	it('didOpen 尚未落地时变更按打开补发，而不是先发 didChange', async () => {
		const harness = createHost(async () => null);
		// 直接构造「已归属、会话运行、尚未 didOpen」的中间态
		harness.state.openOrUpdate(URI, 'python', 'v0');
		harness.state.setOwners(URI, new Set([ROUTE.serverId]));
		harness.useSession();

		await expect(changeSessionDocument(harness.host, URI, 'v1')).resolves.toBe(true);
		expect(harness.notifications).toHaveLength(1);
		expect(harness.notifications[0]).toMatchObject({ method: 'textDocument/didOpen' });
		expect(harness.notifications[0]!.params).toMatchObject({ textDocument: { version: 2, text: 'v1' } });
	});

	it('会话就绪后按版本递增串行投递 didChange', async () => {
		const session = { id: ROUTE.serverId, isRunning: () => true } as unknown as LspSessionHandle;
		const harness = createHost(async () => session);

		await openSessionDocument(harness.host, URI, 'v0');
		await Promise.all([
			changeSessionDocument(harness.host, URI, 'v1'),
			changeSessionDocument(harness.host, URI, 'v2'),
		]);
		await tick();

		const methods = harness.notifications.map((item) => item.method);
		expect(methods).toEqual([
			'textDocument/didOpen',
			'textDocument/didChange',
			'textDocument/didChange',
		]);
		expect(harness.notifications[1]!.params).toMatchObject({
			textDocument: { version: 2 },
			contentChanges: [{ text: 'v1' }],
		});
		expect(harness.notifications[2]!.params).toMatchObject({
			textDocument: { version: 3 },
			contentChanges: [{ text: 'v2' }],
		});
	});
});

describe('closeSessionDocument 顺序', () => {
	it('关闭投递 didClose 并清空文档状态', async () => {
		const session = { id: ROUTE.serverId, isRunning: () => true } as unknown as LspSessionHandle;
		const harness = createHost(async () => session);

		await openSessionDocument(harness.host, URI, 'v0');
		await expect(closeSessionDocument(harness.host, URI)).resolves.toBe(true);
		expect(harness.notifications.map((item) => item.method)).toEqual([
			'textDocument/didOpen',
			'textDocument/didClose',
		]);
		expect(harness.state.isOpen(URI)).toBe(false);
	});
});
