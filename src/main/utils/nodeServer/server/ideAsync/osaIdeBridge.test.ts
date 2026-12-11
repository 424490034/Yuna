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
