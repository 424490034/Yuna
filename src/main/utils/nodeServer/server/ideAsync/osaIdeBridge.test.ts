/**
 * osaIdeBridge：委派建线程的窗口自愈行为
 *
 * 覆盖用户需求「IDE 关闭时由 SA 发起委派可自行打开 IDE」：
 * - 无存活 IDE 窗口时先拉起，再建委派线程
 * - 已有窗口时只复用（不重复拉起）
 * - 工作区路径不存在时前置拒绝，不触发拉起
 * - 令牌不匹配时 401
 */
import type { Request, Response } from 'express';

jest.mock('./chatRpc', () => ({ runChatRpcAction: jest.fn(async () => ({ ok: true, id: 't-1' })) }));
jest.mock('../../../routerWin/ide/win', () => ({ getIdeWin: jest.fn(), openIdeWin: jest.fn() }));
/** relay 就绪准备替身 */
const mockEnsureBrowserRelayReady = jest.fn(async () => ({
	engineVersion: '19.2.1',
	engineBuild: '2.4.0+test',
}));
/** relay 状态读取替身 */
const mockReadBrowserRelayStatus = jest.fn(async () => ({
	service: { url: 'http://127.0.0.1:9224', running: true, connected: true },
	extension: { installed: true, dir: 'C:\\relay', needsUpdate: false, needsReload: false },
	upgrade: { action: 'none', reason: 'in-sync', autoReload: false },
	browser: { kind: 'chrome', label: 'Chrome' },
}));
jest.mock('./browserRelayEnsure', () => ({ ensureBrowserRelayReady: mockEnsureBrowserRelayReady }));
jest.mock('../../../aiRuntime/ide/browser/browserRelayCore', () => ({
	readBrowserRelayStatus: mockReadBrowserRelayStatus,
	resolveBrowserRelayEngineBuild: jest.fn(() => '2.4.0+test'),
}));
/** IDE 内置联网工具的执行替身 */
const mockToolExecute = jest.fn(async (..._args: unknown[]) => '{"results":[]}');
/** 只暴露 web__search / web__fetch 两个内置工具条目 */
jest.mock('../../../aiRuntime/core/tools', () => ({
	getToolRegistry: () => ({
		getByName: (name: string) =>
			name === 'web__search' || name === 'web__fetch'
				? { tool: { execute: mockToolExecute } }
				: undefined,
	}),
}));

import { runChatRpcAction } from './chatRpc';
import { getIdeWin, openIdeWin } from '../../../routerWin/ide/win';
import { newIdeBridgeToken, osaIdeBridgeMiddleware } from './osaIdeBridge';

const runChatRpcActionMock = runChatRpcAction as jest.MockedFunction<typeof runChatRpcAction>;
const getIdeWinMock = getIdeWin as jest.MockedFunction<typeof getIdeWin>;
const openIdeWinMock = openIdeWin as jest.MockedFunction<typeof openIdeWin>;

/** 构造桥请求/响应桩 */
function makeReqRes(token: string, body: unknown) {
	const req = { headers: { 'x-osa-bridge': token }, body } as unknown as Request;
	const res = {
		statusCode: 200,
		status(code: number) {
			res.statusCode = code;
			return res;
		},
		json(payload: unknown) {
			(res as unknown as { payload: unknown }).payload = payload;
			return res;
		},
	} as unknown as Response & { payload?: unknown; statusCode: number };
	return { req, res };
}

const MIDDLEWARE = osaIdeBridgeMiddleware();

beforeEach(() => {
	jest.clearAllMocks();
});

it('无存活 IDE 窗口时先拉起 IDE，再建委派线程', async () => {
	getIdeWinMock.mockReturnValue(undefined);
	const token = newIdeBridgeToken();
	const { req, res } = makeReqRes(token, {
		action: 'chat.createThread',
		args: [{ workspacePath: process.cwd() }],
	});

	await MIDDLEWARE(req, res, () => undefined);

	expect(openIdeWinMock).toHaveBeenCalledWith({ jump: { target: 'ide' } });
	// 拉起先于建线程：调用顺序可证明「先开窗口再委派」
	expect(openIdeWinMock.mock.invocationCallOrder[0]).toBeLessThan(
		runChatRpcActionMock.mock.invocationCallOrder[0],
	);
	expect(runChatRpcActionMock).toHaveBeenCalledWith('threads:createScoped', [process.cwd()], '');
	expect((res as unknown as { payload?: unknown }).payload).toEqual({ ok: true, id: 't-1' });
});

it('已有存活 IDE 窗口时只复用，不重复拉起', async () => {
	getIdeWinMock.mockReturnValue({ id: 1 } as unknown as ReturnType<typeof getIdeWin>);
	const token = newIdeBridgeToken();
	const { req, res } = makeReqRes(token, {
		action: 'chat.createThread',
		args: [{ workspacePath: process.cwd() }],
	});

	await MIDDLEWARE(req, res, () => undefined);

	expect(openIdeWinMock).not.toHaveBeenCalled();
	expect(runChatRpcActionMock).toHaveBeenCalledWith('threads:createScoped', [process.cwd()], '');
});

it('工作区路径不存在时前置拒绝且不拉起 IDE', async () => {
	getIdeWinMock.mockReturnValue(undefined);
	const token = newIdeBridgeToken();
	const { req, res } = makeReqRes(token, {
		action: 'chat.createThread',
		args: [{ workspacePath: 'Z:\\osa-not-exist-workspace' }],
	});

	await MIDDLEWARE(req, res, () => undefined);

	expect(openIdeWinMock).not.toHaveBeenCalled();
	expect(runChatRpcActionMock).not.toHaveBeenCalled();
	expect((res as unknown as { payload?: { error?: string } }).payload?.error).toBe('workspace-not-found');
});

it('令牌不匹配时返回 401 且不建线程', async () => {
	const token = newIdeBridgeToken();
	const { req, res } = makeReqRes(`${token}-wrong`, {
		action: 'chat.createThread',
		args: [{ workspacePath: process.cwd() }],
	});

	await MIDDLEWARE(req, res, () => undefined);

	expect((res as unknown as { statusCode: number }).statusCode).toBe(401);
	expect(runChatRpcActionMock).not.toHaveBeenCalled();
});

it('chat.recover 透传恢复决策（连续失败上限门的自动继续）', async () => {
	const token = newIdeBridgeToken();
	const payload = { recoveryId: 'ml:t:1:0', action: 'continue', hint: '用绝对路径重试' };
	const { req, res } = makeReqRes(token, { action: 'chat.recover', args: [payload] });

	await MIDDLEWARE(req, res, () => undefined);

	expect(runChatRpcActionMock).toHaveBeenCalledWith('agent:mistakeLimitRespond', [payload], '');
});

it('chat.recover 缺 recoveryId 时拒绝且不派发', async () => {
	const token = newIdeBridgeToken();
	const { req, res } = makeReqRes(token, { action: 'chat.recover', args: [{ action: 'continue' }] });

	await MIDDLEWARE(req, res, () => undefined);

	expect(runChatRpcActionMock).not.toHaveBeenCalled();
	expect((res as unknown as { payload?: { error?: string } }).payload?.error).toBe('invalid-payload');
});

it('chat.abort 透传中止（自愈时先停掉起不来的线程）', async () => {
	const token = newIdeBridgeToken();
	const { req, res } = makeReqRes(token, { action: 'chat.abort', args: [{ threadId: 't-9' }] });

	await MIDDLEWARE(req, res, () => undefined);

	expect(runChatRpcActionMock).toHaveBeenCalledWith('chat:abort', [{ threadId: 't-9' }], '');
	expect((res as unknown as { payload?: unknown }).payload).toEqual({ ok: true, threadId: 't-9' });
});

it('chat.abort 缺 threadId 时拒绝且不派发', async () => {
	const token = newIdeBridgeToken();
	const { req, res } = makeReqRes(token, { action: 'chat.abort', args: [{}] });

	await MIDDLEWARE(req, res, () => undefined);

	expect(runChatRpcActionMock).not.toHaveBeenCalled();
	expect((res as unknown as { payload?: { error?: string } }).payload?.error).toBe('invalid-payload');
});

it('chat.activity 汇总产出与待办，并给出工作区指纹', async () => {
	const token = newIdeBridgeToken();
	(runChatRpcActionMock as unknown as jest.Mock).mockImplementation(async (action: string) => {
		if (action === 'threads:messages') {
			return { ok: true, messages: [{ role: 'user' }, { role: 'assistant' }] };
		}
		if (action === 'chat:pendingInteractions') return { ok: true, items: [] };
		if (action === 'agent:getSession') {
			return { ok: true, session: { agents: { a: { status: 'running', lastError: null } } } };
		}
		return { ok: true };
	});
	const { req, res } = makeReqRes(token, {
		action: 'chat.activity',
		args: [{ threadId: 't-1', workspacePath: process.cwd() }],
	});

	await MIDDLEWARE(req, res, () => undefined);

	const payload = (res as unknown as {
		payload?: { ok: boolean; assistant: number; pending: number; status: string; fp: string };
	}).payload;
	expect(payload?.ok).toBe(true);
	expect(payload?.assistant).toBe(1);
	expect(payload?.pending).toBe(0);
	expect(payload?.status).toBe('running');
	// 指纹必须非空：握手靠它判断「工作区是否发生变化」
	expect(typeof payload?.fp).toBe('string');
	expect((payload?.fp ?? '').length).toBeGreaterThan(0);
});

it('chat.activity 只给工作区时回指纹基线（不查线程）', async () => {
	const token = newIdeBridgeToken();
	const { req, res } = makeReqRes(token, {
		action: 'chat.activity',
		args: [{ workspacePath: process.cwd() }],
	});

	await MIDDLEWARE(req, res, () => undefined);

	const payload = (res as unknown as { payload?: { ok: boolean; assistant: number; fp: string } }).payload;
	expect(payload?.ok).toBe(true);
	expect(payload?.assistant).toBe(0);
	expect((payload?.fp ?? '').length).toBeGreaterThan(0);
	expect(runChatRpcActionMock).not.toHaveBeenCalled();
});

it('browser.relayStatus 默认先准备中继并返回精简状态', async () => {
	const token = newIdeBridgeToken();
	const { req, res } = makeReqRes(token, { action: 'browser.relayStatus', args: [] });

	await MIDDLEWARE(req, res, () => undefined);

	expect(mockEnsureBrowserRelayReady).toHaveBeenCalledTimes(1);
	expect(mockReadBrowserRelayStatus).toHaveBeenCalledWith('19.2.1', { engineBuild: '2.4.0+test' });
	expect((res as unknown as { payload?: unknown }).payload).toEqual({
		ok: true,
		status: {
			service: { url: 'http://127.0.0.1:9224', running: true, connected: true },
			extension: { installed: true, needsUpdate: false, needsReload: false },
			browser: { kind: 'chrome', label: 'Chrome' },
		},
	});
});

it('browser.relayStatus ensure=false 时只读状态不触发准备', async () => {
	const token = newIdeBridgeToken();
	const { req, res } = makeReqRes(token, { action: 'browser.relayStatus', args: [{ ensure: false }] });

	await MIDDLEWARE(req, res, () => undefined);

	expect(mockEnsureBrowserRelayReady).not.toHaveBeenCalled();
	expect(mockReadBrowserRelayStatus).toHaveBeenCalledWith(undefined, { engineBuild: '2.4.0+test' });
});

it('browser.relayStatus 准备失败时返回 ok:false 与错误信息', async () => {
	mockEnsureBrowserRelayReady.mockRejectedValueOnce(new Error('relay-boom'));
	const token = newIdeBridgeToken();
	const { req, res } = makeReqRes(token, { action: 'browser.relayStatus', args: [] });

	await MIDDLEWARE(req, res, () => undefined);

	expect((res as unknown as { payload?: unknown }).payload).toEqual({ ok: false, error: 'relay-boom' });
});

it('team.update 经由 Team Core 权威建任务并返回任务视图（真实桥到 Team Core 接线）', async () => {
	const os = await import('node:os');
	const pathMod = await import('node:path');
	const fsMod = await import('node:fs');
	const { setTeamCoreRoot } = await import('../../../aiRuntime/ide/team/teamCoreStore');
	const dir = fsMod.mkdtempSync(pathMod.join(os.tmpdir(), 'osa-bridge-team-'));
	setTeamCoreRoot(dir);
	try {
		const token = newIdeBridgeToken();
		const env = {
			teamId: 'sa-group:77',
			actorId: '1',
			roster: {
				leadId: '1',
				members: [
					{ id: '1', name: 'lead', isLead: true },
					{ id: '2', name: 'member-1', isLead: false },
				],
				workspace: 'D:\\repo',
				enabled: true,
			},
			payload: { action: 'create', title: '桥接建任务' },
		};
		const { req, res } = makeReqRes(token, { action: 'team.update', args: [env] });
		await MIDDLEWARE(req, res, () => undefined);
		const payload = (res as unknown as { payload?: { ok?: boolean; task?: { id?: string; owner?: string } } }).payload;
		expect(payload?.ok).toBe(true);
		expect(payload?.task?.id).toBe('task-1');

		const listReq = makeReqRes(token, { action: 'team.list', args: [env] });
		await MIDDLEWARE(listReq.req, listReq.res, () => undefined);
		const list = (listReq.res as unknown as { payload?: { tasks?: Array<{ id: string }> } }).payload;
		expect(list?.tasks?.map((t) => t.id)).toEqual(['task-1']);
	} finally {
		fsMod.rmSync(dir, { recursive: true, force: true });
	}
});

it('team.update 未知动作/缺信封返回 ok:false 且带错误码（不崩桥）', async () => {
	const token = newIdeBridgeToken();
	const { req, res } = makeReqRes(token, { action: 'team.update', args: [] });
	await MIDDLEWARE(req, res, () => undefined);
	const payload = (res as unknown as { payload?: { ok?: boolean; code?: string } }).payload;
	expect(payload?.ok).toBe(false);
	expect(payload?.code).toBe('TEAM_TASK_INVALID');
});

it('web.search 调 IDE 内置 web__search 并把文本带回桥响应', async () => {
	mockToolExecute.mockResolvedValueOnce('{"results":[{"title":"A"}]}');
	const token = newIdeBridgeToken();
	const { req, res } = makeReqRes(token, {
		action: 'web.search',
		args: [{ query: '今天的 AI 新闻' }],
	});
	await MIDDLEWARE(req, res, () => undefined);
	expect(mockToolExecute).toHaveBeenCalledWith({ query: '今天的 AI 新闻' });
	expect((res as unknown as { payload?: unknown }).payload).toEqual({
		ok: true,
		text: '{"results":[{"title":"A"}]}',
	});
});

it('web.fetch 调 IDE 内置 web__fetch（单链接包装成 urls）', async () => {
	mockToolExecute.mockResolvedValueOnce('# 正文');
	const token = newIdeBridgeToken();
	const { req, res } = makeReqRes(token, {
		action: 'web.fetch',
		args: [{ url: 'https://example.com/a' }],
	});
	await MIDDLEWARE(req, res, () => undefined);
	expect(mockToolExecute).toHaveBeenCalledWith({ urls: ['https://example.com/a'] });
	expect((res as unknown as { payload?: unknown }).payload).toEqual({ ok: true, text: '# 正文' });
});

it('web.search 缺 query 时拒绝且不调内置工具', async () => {
	mockToolExecute.mockClear();
	const token = newIdeBridgeToken();
	const { req, res } = makeReqRes(token, { action: 'web.search', args: [{}] });
	await MIDDLEWARE(req, res, () => undefined);
	expect(mockToolExecute).not.toHaveBeenCalled();
	expect((res as unknown as { payload?: unknown }).payload).toEqual({
		ok: false,
		error: 'invalid-payload',
	});
});
