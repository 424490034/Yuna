/**
 * 按轮联网开关链路测试：
 * chat:send 透传到轮次选项；queue:enqueue 持久化 webSearch，出队派发保持同一开关。
 */

import './helpers/messagePortPolyfill';
// info mock 必须先于 chatRpc 引入
import './helpers/chatRpcMockEnv';

// info ACP 层替身：避免终端分流依赖真实实现
jest.mock('../../ai/codeCliAcp', () => ({
	addAcpEventTap: jest.fn(() => () => undefined),
	acpEnsureTerminalSession: jest.fn(async () => undefined),
	acpPromptTerminal: jest.fn(() => new Promise<void>(() => undefined)),
	acpStopTerminal: jest.fn(),
	acpCloseTerminal: jest.fn(async () => undefined),
	acpAnswerTerminalPermission: jest.fn(() => true),
	markTerminalRoutedThread: jest.fn(),
}));

import chatRpc, { clearIdeChatStore } from '../chatRpc';
import {
	runIdeChatTurn,
	isIdeChatRunning,
} from '../../../../aiRuntime/ide/chat/ideChatService';

type ChatProps = Parameters<typeof chatRpc>[0];

/** 构造 chatRpc 入参（与 nodeServer 请求信封同构） */
function makeChatProps(action: string, args: unknown[], winId = ''): ChatProps {
	return {
		requestBody: { body: { action, args, ...(winId ? { yunaWinId: winId } : {}) } },
	} as unknown as ChatProps;
}

/** 队列项形状（只取本测试关心的联网开关） */
interface WebSearchQueueItem {
	status: string;
	text: string;
	webSearch?: boolean;
}

let threadId = '';

beforeEach(async () => {
	clearIdeChatStore();
	jest.clearAllMocks();
	(isIdeChatRunning as jest.Mock).mockReturnValue(false);
	const created = (await chatRpc(makeChatProps('threads:create', []))) as unknown as {
		id: string;
	};
	threadId = created.id;
});

/** 取出最近一次轮次选项 */
function lastTurnOptions(): Record<string, unknown> {
	const calls = (runIdeChatTurn as jest.Mock).mock.calls;
	const last = calls[calls.length - 1];
	if (!last) {
		throw new Error('runIdeChatTurn 未被调用');
	}
	return last[0] as Record<string, unknown>;
}

describe('chat:send 按轮联网开关', () => {
	it('显式 false 透传到本轮选项', async () => {
		await chatRpc(
			makeChatProps('chat:send', [{ threadId, text: '关闭联网', webSearch: false }]),
		);

		expect(runIdeChatTurn).toHaveBeenCalled();
		expect(lastTurnOptions().webSearch).toBe(false);
	});

	it('缺失字段时维持既有工具面（undefined）', async () => {
		await chatRpc(makeChatProps('chat:send', [{ threadId, text: '保持现状' }]));

		expect(runIdeChatTurn).toHaveBeenCalled();
		expect(lastTurnOptions().webSearch).toBeUndefined();
	});
});

describe('queue:enqueue 按轮联网开关', () => {
	it('入队持久化 webSearch，出队派发保留', async () => {
		(isIdeChatRunning as jest.Mock).mockReturnValue(true);
		const enqueued = (await chatRpc(
			makeChatProps('queue:enqueue', [
				{ threadId, text: '排队关闭联网', webSearch: false },
			]),
		)) as unknown as { ok: boolean; queue: WebSearchQueueItem[] };

		expect(enqueued.ok).toBe(true);
		expect(enqueued.queue[0].webSearch).toBe(false);
		expect(runIdeChatTurn).not.toHaveBeenCalled();

		const listed = (await chatRpc(makeChatProps('queue:list', [threadId]))) as unknown as {
			queue: WebSearchQueueItem[];
		};
		expect(listed.queue[0].webSearch).toBe(false);

		(isIdeChatRunning as jest.Mock).mockReturnValue(false);
		await chatRpc(makeChatProps('queue:resume', [{ threadId }]));
		await new Promise((resolve) => setImmediate(resolve));

		expect(runIdeChatTurn).toHaveBeenCalled();
		expect(lastTurnOptions().webSearch).toBe(false);
	});

	it('缺失 webSearch 入队不新增字段，出队维持现状', async () => {
		(isIdeChatRunning as jest.Mock).mockReturnValue(true);
		const enqueued = (await chatRpc(
			makeChatProps('queue:enqueue', [{ threadId, text: '排队默认联网策略' }]),
		)) as unknown as { queue: WebSearchQueueItem[] };

		expect(enqueued.queue[0].webSearch).toBeUndefined();

		(isIdeChatRunning as jest.Mock).mockReturnValue(false);
		await chatRpc(makeChatProps('queue:resume', [{ threadId }]));
		await new Promise((resolve) => setImmediate(resolve));

		expect(lastTurnOptions().webSearch).toBeUndefined();
	});
});
