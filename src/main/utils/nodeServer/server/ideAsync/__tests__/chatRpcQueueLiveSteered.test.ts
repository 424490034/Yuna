/**
 * queue_update/liveSteered 窄化写入测试：
 * - 队首已消费（promoted）时事件与列表均携带 liveSteered 计数；
 * - 未消费队列保持 0，不误报可撤回性。
 */

import './helpers/messagePortPolyfill';
// info mock 必须先于 chatRpc 引入
import './helpers/chatRpcMockEnv';

import chatRpc, { clearIdeChatStore, readSnapshot } from '../chatRpc';
import { isIdeChatRunning, pushIdeChatEvent } from '../../../../aiRuntime/ide/chat/ideChatService';

type ChatProps = Parameters<typeof chatRpc>[0];

/** 构造 chatRpc 入参 */
function makeChatProps(action: string, args: unknown[]): ChatProps {
  return { requestBody: { body: { action, args, yunaWinId: 'w1' } } } as unknown as ChatProps;
}

describe('queue liveSteered 窄化写入', () => {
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

  afterEach(async () => {
    // info 清空残留队列，避免兜底看门狗跨用例扫描
    const snapshot = readSnapshot();
    for (const item of snapshot.pendingQueues[threadId] ?? []) {
      await chatRpc(makeChatProps('queue:remove', [{ threadId, itemId: item.id }]));
    }
    (isIdeChatRunning as jest.Mock).mockReturnValue(false);
  });

  it('队首 promoted 时 queue_update/queue:list 携带 liveSteered', async () => {
    // info 运行中入队避免被立即派发
    (isIdeChatRunning as jest.Mock).mockReturnValue(true);
    const enqueued = (await chatRpc(
      makeChatProps('queue:enqueue', [
        { threadId, text: '第一条' },
      ]),
    )) as unknown as { queue: Array<{ id: string; status: string }> };
    const second = (await chatRpc(
      makeChatProps('queue:enqueue', [
        { threadId, text: '第二条' },
      ]),
    )) as unknown as { queue: Array<{ id: string; status: string }> };

    // info 模拟队首已被 agent 消费（流式引导）
    const snapshot = readSnapshot();
    snapshot.pendingQueues[threadId][0].status = 'promoted';

    (pushIdeChatEvent as jest.Mock).mockClear();
    const reordered = (await chatRpc(
      makeChatProps('queue:reorder', [
        { threadId, orderedIds: [enqueued.queue[0].id, second.queue[1].id] },
      ]),
    )) as unknown as { ok: boolean };
    expect(reordered.ok).toBe(true);

    const queueEvent = (pushIdeChatEvent as jest.Mock).mock.calls
      .map((call) => call[1] as { type?: string; liveSteered?: number })
      .find((event) => event?.type === 'queue_update');
    expect(queueEvent?.liveSteered).toBe(1);

    const listed = (await chatRpc(makeChatProps('queue:list', [threadId]))) as unknown as {
      liveSteered: number;
    };
    expect(listed.liveSteered).toBe(1);
  });

  it('全部 queued 时 liveSteered 为 0', async () => {
    (isIdeChatRunning as jest.Mock).mockReturnValue(true);
    await chatRpc(makeChatProps('queue:enqueue', [{ threadId, text: '等待中' }]));
    const listed = (await chatRpc(makeChatProps('queue:list', [threadId]))) as unknown as {
      liveSteered: number;
    };
    expect(listed.liveSteered).toBe(0);
  });
});
