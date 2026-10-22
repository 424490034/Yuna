/**
 * serviceRpc 会话可见性测试 — 面板列举过滤、动作越权拦截与会话标识校验。
 *
 * 以替身注入守护进程客户端（不拉起真实守护进程），覆盖：
 * - services:list 只列出来源线程为本会话、且非终态的条目；
 * - 缺省会话标识时的可见性口径（双方都缺省才算匹配）；
 * - services:logs / stop / restart / status 对不可见条目返回「服务不存在」且不下发动作；
 * - 会话标识按动作位次解析（服务名以 thread- 开头时不误判为会话标识）；
 * - 服务端只认快照中真实存在的线程（凭空构造的 threadId 视为无归属）。
 */

import type {
	DaemonOperation,
	DaemonSnapshot,
} from '../../../../aiRuntime/ide/services/daemon/protocolTypes';

/** 守护进程请求替身（按协议操作返回结果） */
const mockDaemonRequest = jest.fn<Promise<unknown>, [DaemonOperation]>();

jest.mock('../../../../aiRuntime/ide/services/daemon/daemonClient', () => ({
	createDaemonClient: jest.fn(async () => ({
		request: mockDaemonRequest,
		onCompletion: jest.fn(),
		close: jest.fn(),
	})),
}));

jest.mock('../../../../aiRuntime/ide/services/daemon/brokerPath', () => ({
	resolveBrokerScriptPath: jest.fn(() => '/tmp/yuna-broker.js'),
}));

jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
	readIdeUserDataDir: jest.fn(() => '/tmp/yuna-user-data'),
	readExecChannelCapabilities: jest.fn(() => ({
		ptyEnabled: true,
		backgroundEnabled: true,
		serviceEnabled: true,
		serviceRegistryLimit: 8,
	})),
}));

jest.mock('../workspaceWindowRoots', () => ({
	readIdeRootForWindow: jest.fn(() => '/workspace/demo'),
}));

jest.mock('../chatRpc', () => ({
	readSnapshot: jest.fn(() => ({ threads: mockThreads })),
	resolveThreadWorkspaceRoot: jest.fn(() => '/workspace/demo'),
}));

jest.mock('../../../../logger', () => ({
	aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import serviceRpc from '../serviceRpc';

/** 处理器入参类型 */
type Props = Parameters<typeof serviceRpc>[0];

/** 面板列举响应 */
type ListResponse = { ok?: boolean; error?: string; services?: Array<{ name: string; state: string }> };

/** 面板动作响应 */
type ActionResponse = { ok?: boolean; error?: string; text?: string; statusText?: string };

/** 守护进程侧的快照集合（供替身返回） */
let mockSnapshots: DaemonSnapshot[] = [];

/** 服务端快照中已存在的线程（会话标识校验的依据） */
let mockThreads: Array<{ id: string }> = [{ id: 'thread-a' }, { id: 'thread-b' }];

/** 构造运行快照 */
function snapshot(patch: Partial<DaemonSnapshot> = {}): DaemonSnapshot {
	return {
		name: 'svc',
		id: 'inst-1',
		state: 'running',
		createdAt: 1,
		startedAt: 2,
		restartCount: 0,
		outputBytes: 0,
		persist: false,
		detached: false,
		...patch,
	};
}

/** 构造 RPC 入参 */
function makeProps(action: string, args: unknown[]): Props {
	return {
		requestBody: { body: { action, args, yunaWinId: 'win-panel' } },
	} as unknown as Props;
}

/** 是否下发过指定协议操作 */
function calledWithOp(op: DaemonOperation['op']): boolean {
	return mockDaemonRequest.mock.calls.some(
		(call) => (call[0] as DaemonOperation).op === op,
	);
}

beforeEach(() => {
	mockSnapshots = [];
	mockThreads = [{ id: 'thread-a' }, { id: 'thread-b' }];
	mockDaemonRequest.mockReset();
	mockDaemonRequest.mockImplementation(async (operation: DaemonOperation) => {
		switch (operation.op) {
			case 'list':
				return { daemons: mockSnapshots };
			case 'describe': {
				const found = mockSnapshots.find((item) => item.name === operation.name);
				if (!found) {
					throw new Error(`service ${operation.name} not found`);
				}
				return { daemon: found };
			}
			case 'logs':
				return { text: 'log lines' };
			case 'stop':
			case 'restart':
				return { daemon: mockSnapshots.find((item) => item.name === operation.name) };
			default:
				return {};
		}
	});
});

describe('services:list 列举口径', () => {
	it('只列出来源线程为本会话且非终态的条目', async () => {
		mockSnapshots = [
			snapshot({ name: 'mine', owner: 'thread-a', state: 'running' }),
			snapshot({ name: 'other', owner: 'thread-b', state: 'running' }),
			snapshot({ name: 'exited', owner: 'thread-a', state: 'exited' }),
			snapshot({ name: 'failed', owner: 'thread-a', state: 'failed' }),
		];
		const resp = (await serviceRpc(makeProps('services:list', ['thread-a']))) as ListResponse;
		expect(resp.ok).toBe(true);
		expect((resp.services ?? []).map((item) => item.name)).toEqual(['mine']);
	});

	it('缺省会话标识时只列出同样无来源线程的条目', async () => {
		mockSnapshots = [snapshot({ name: 'owned', owner: 'thread-a' }), snapshot({ name: 'orphan' })];
		const resp = (await serviceRpc(makeProps('services:list', []))) as ListResponse;
		expect(resp.ok).toBe(true);
		expect((resp.services ?? []).map((item) => item.name)).toEqual(['orphan']);
	});

	it('声明服务端不存在的会话标识时按无归属处理，不泄露任何条目', async () => {
		mockSnapshots = [snapshot({ name: 'mine', owner: 'thread-a' }), snapshot({ name: 'other', owner: 'thread-b' })];
		const resp = (await serviceRpc(makeProps('services:list', ['thread-not-exist']))) as ListResponse;
		expect(resp.ok).toBe(true);
		expect(resp.services).toEqual([]);
	});
});

describe('会话标识按动作位次解析', () => {
	/** 服务名以 thread- 开头的动作用例（会话标识在各动作的固定位次上） */
	const PREFIX_CASES = [
		{ action: 'services:stop', args: ['thread-fake', 'thread-a'], op: 'stop' },
		{ action: 'services:logs', args: ['thread-fake', 200, 'thread-a'], op: 'logs' },
	];

	it.each(PREFIX_CASES)('服务名以 thread- 开头时 $action 仍可执行', async ({ action, args, op }) => {
		mockSnapshots = [snapshot({ name: 'thread-fake', owner: 'thread-a' })];
		const resp = (await serviceRpc(makeProps(action, args))) as ActionResponse;
		expect(resp.ok).toBe(true);
		expect(calledWithOp(op as DaemonOperation['op'])).toBe(true);
	});

	it('服务名以 thread- 开头时仍可列举', async () => {
		mockSnapshots = [snapshot({ name: 'thread-fake', owner: 'thread-a' })];
		const resp = (await serviceRpc(makeProps('services:list', ['thread-a']))) as ListResponse;
		expect((resp.services ?? []).map((item) => item.name)).toEqual(['thread-fake']);
	});

	it('会话标识位次缺失时视为无归属（不按前缀猜测）', async () => {
		mockSnapshots = [snapshot({ name: 'mine', owner: 'thread-a' })];
		const resp = (await serviceRpc(makeProps('services:stop', ['mine']))) as ActionResponse;
		expect(resp).toEqual({ ok: false, error: 'service not found: mine' });
		expect(calledWithOp('stop')).toBe(false);
	});
});

describe('面板动作的会话可见性校验', () => {
	/** 跨会话条目的动作用例 */
	const CROSS_CASES = [
		{ action: 'services:logs', args: ['other', 200, 'thread-a'], op: 'logs' },
		{ action: 'services:stop', args: ['other', 'thread-a'], op: 'stop' },
		{ action: 'services:restart', args: ['other', 'thread-a'], op: 'restart' },
		{ action: 'services:status', args: ['other', 'thread-a'], op: 'stop' },
	];

	it.each(CROSS_CASES)('$action 对其它会话的条目按服务不存在处理且不下发动作', async ({ action, args, op }) => {
		mockSnapshots = [snapshot({ name: 'other', owner: 'thread-b' })];
		const resp = (await serviceRpc(makeProps(action, args))) as ActionResponse;
		expect(resp).toEqual({ ok: false, error: 'service not found: other' });
		expect(calledWithOp(op as DaemonOperation['op'])).toBe(false);
	});

	it('终态条目不进入面板且对其动作按服务不存在处理', async () => {
		mockSnapshots = [snapshot({ name: 'dead', owner: 'thread-a', state: 'exited' })];
		const listResp = (await serviceRpc(makeProps('services:list', ['thread-a']))) as ListResponse;
		expect(listResp.services).toEqual([]);
		const stopResp = (await serviceRpc(makeProps('services:stop', ['dead', 'thread-a']))) as ActionResponse;
		expect(stopResp).toEqual({ ok: false, error: 'service not found: dead' });
		expect(calledWithOp('stop')).toBe(false);
	});
});

describe('本会话可见条目的动作', () => {
	/** 本会话条目的动作用例 */
	const OWN_CASES = [
		{ action: 'services:logs', args: ['mine', 200, 'thread-a'], op: 'logs' },
		{ action: 'services:stop', args: ['mine', 'thread-a'], op: 'stop' },
		{ action: 'services:restart', args: ['mine', 'thread-a'], op: 'restart' },
	];

	it.each(OWN_CASES)('$action 正常下发动作', async ({ action, args, op }) => {
		mockSnapshots = [snapshot({ name: 'mine', owner: 'thread-a' })];
		const resp = (await serviceRpc(makeProps(action, args))) as ActionResponse;
		expect(resp.ok).toBe(true);
		expect(calledWithOp(op as DaemonOperation['op'])).toBe(true);
	});

	it('services:logs 正常返回日志正文', async () => {
		mockSnapshots = [snapshot({ name: 'mine', owner: 'thread-a' })];
		const resp = (await serviceRpc(makeProps('services:logs', ['mine', 200, 'thread-a']))) as ActionResponse;
		expect(resp.text).toBe('log lines');
	});
});
