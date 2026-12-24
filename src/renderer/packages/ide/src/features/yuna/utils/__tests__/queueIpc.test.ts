/**
 * 队列 IPC 包装器测试：验证通道/载荷正确性与防御性回包收敛。
 */
import {
	pauseChatQueue,
	removeChatQueueItem,
	reorderChatQueue,
	resumeChatQueue,
	takeChatQueueItem,
	terminateAndSendQueueHead,
} from '../../../../../../agent-chat/src/utils/queueIpc';
import type { IdeChatQueueItem } from '../../../../../../agent-chat/src/types/queueTypes';

type Shell = NonNullable<Window['yunaShell']>;

/** 构造只实现 invoke 的最小 shell 句柄 */
function buildShell(respond: (channel: string, arg0: unknown) => unknown) {
	const invoke = jest.fn((channel: string, arg0: unknown) => Promise.resolve(respond(channel, arg0)));
	return { shell: { invoke } as unknown as Shell, invoke };
}

/** 测试用队列条目 */
const ITEM: IdeChatQueueItem = { id: 'i1', createdAt: 0, status: 'queued', text: 'x' };

describe('queue 写操作包装器', () => {
	it('reorderChatQueue 传通道与载荷并回传最新队列状态', async () => {
		const { shell, invoke } = buildShell(() => ({ ok: true, queue: [ITEM], paused: true }));
		const state = await reorderChatQueue(shell, { threadId: 't1', orderedIds: ['i1'] });
		expect(invoke).toHaveBeenCalledWith('queue:reorder', { threadId: 't1', orderedIds: ['i1'] });
		expect(state).toEqual({ queue: [ITEM], paused: true });
	});

	it('removeChatQueueItem 传通道与载荷', async () => {
		const { shell, invoke } = buildShell(() => ({ ok: true, queue: [] }));
		const state = await removeChatQueueItem(shell, { threadId: 't1', itemId: 'i1' });
		expect(invoke).toHaveBeenCalledWith('queue:remove', { threadId: 't1', itemId: 'i1' });
		expect(state).toEqual({ queue: [], paused: false });
	});

	it('pause/resume/terminateAndSendHead 使用 threadId 对象载荷', async () => {
		const cases: Array<[(shell: Shell, threadId: string) => Promise<unknown>, string]> = [
			[pauseChatQueue, 'queue:pause'],
			[resumeChatQueue, 'queue:resume'],
			[terminateAndSendQueueHead, 'queue:terminateAndSendHead'],
		];
		for (const [invokeWrapper, channel] of cases) {
			const { shell, invoke } = buildShell(() => ({ ok: true, queue: [] }));
			await invokeWrapper(shell, 't1');
			expect(invoke).toHaveBeenCalledWith(channel, { threadId: 't1' });
		}
	});

	it('回包 ok 非 true 时返回 null', async () => {
		const { shell } = buildShell(() => ({ ok: false, queue: [] }));
		expect(await reorderChatQueue(shell, { threadId: 't1', orderedIds: [] })).toBeNull();
	});

	it('通道抛出异常时返回 null', async () => {
		const invoke = jest.fn(() => Promise.reject(new Error('boom')));
		const shell = { invoke } as unknown as Shell;
		expect(await pauseChatQueue(shell, 't1')).toBeNull();
	});
});

describe('takeChatQueueItem', () => {
	it('成功时回传条目与最新队列', async () => {
		const { shell, invoke } = buildShell(() => ({ ok: true, item: ITEM, queue: [] }));
		const result = await takeChatQueueItem(shell, { threadId: 't1', itemId: 'i1' });
		expect(invoke).toHaveBeenCalledWith('queue:take', { threadId: 't1', itemId: 'i1' });
		expect(result).toEqual({ item: ITEM, queue: [] });
	});

	it('回包缺少 item 时返回 null', async () => {
		const { shell } = buildShell(() => ({ ok: true, queue: [] }));
		expect(await takeChatQueueItem(shell, { threadId: 't1', itemId: 'i1' })).toBeNull();
	});
});
