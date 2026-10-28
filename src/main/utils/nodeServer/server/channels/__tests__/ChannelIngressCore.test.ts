/**
 * ChannelIngressCore 测试：去重隔离、8 秒批处理、命令优先与账号维度批处理。
 */

import { ChannelIngressCore } from '../ChannelIngressCore';
import type { ChannelAdapter, InboundMessage } from '../types';
import { TELEGRAM_CAPABILITY } from '../types';

/** 构造最小适配器 */
function makeAdapter(channelType = 'telegram'): ChannelAdapter {
  return {
    channelType,
    capabilities: TELEGRAM_CAPABILITY,
  } as unknown as ChannelAdapter;
}

/** 构造入站消息 */
function makeMessage(id: string, text: string): InboundMessage {
  return {
    channelType: 'telegram',
    externalChatId: 'chat-1',
    externalMessageId: id,
    externalUserId: 'user-1',
    senderName: 'Tester',
    parts: [{ type: 'text', text }],
    receivedAt: 1,
  };
}

/** 内存去重器 */
function createDeduplicator(): { checkAndMark(key: string): boolean } {
  const seen = new Set<string>();
  return {
    checkAndMark(key: string): boolean {
      if (seen.has(key)) return true;
      seen.add(key);
      return false;
    },
  };
}

describe('ChannelIngressCore 去重与批处理', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('相同消息 ID 在不同账号 / 渠道下互不干扰', async () => {
    const dispatch = jest.fn(async () => {});
    const core = new ChannelIngressCore({
      deduplicator: createDeduplicator(),
      commandExecutor: async () => false,
    });
    const adapter = makeAdapter();

    const first = core.ingest(adapter, makeMessage('m-1', 'A'), { accountId: 'acc-1', dispatch });
    const second = core.ingest(adapter, makeMessage('m-1', 'B'), { accountId: 'acc-2', dispatch });
    await jest.advanceTimersByTimeAsync(8000);
    await Promise.all([first, second]);

    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  it('同账号重复投递只分发一次', async () => {
    const dispatch = jest.fn(async () => {});
    const core = new ChannelIngressCore({
      deduplicator: createDeduplicator(),
      commandExecutor: async () => false,
    });
    const adapter = makeAdapter();

    const first = core.ingest(adapter, makeMessage('m-2', 'A'), { accountId: 'acc-1', dispatch });
    const duplicate = core.ingest(adapter, makeMessage('m-2', 'A'), { accountId: 'acc-1', dispatch });
    await jest.advanceTimersByTimeAsync(8000);
    await Promise.all([first, duplicate]);

    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it('8 秒窗口内的连续消息合并为一次分发', async () => {
    const dispatch = jest.fn(
      async (_adapter: ChannelAdapter, _message: InboundMessage) => {},
    );
    const core = new ChannelIngressCore({
      deduplicator: createDeduplicator(),
      commandExecutor: async () => false,
    });
    const adapter = makeAdapter();

    const first = core.ingest(adapter, makeMessage('m-3', '第一段'), { accountId: 'acc-1', dispatch });
    const second = core.ingest(adapter, makeMessage('m-4', '第二段'), { accountId: 'acc-1', dispatch });
    const third = core.ingest(adapter, makeMessage('m-5', '第三段'), { accountId: 'acc-1', dispatch });
    await jest.advanceTimersByTimeAsync(8000);
    await Promise.all([first, second, third]);

    expect(dispatch).toHaveBeenCalledTimes(1);
    const merged = dispatch.mock.calls[0][1] as InboundMessage;
    expect(merged.parts).toEqual([
      { type: 'text', text: '第一段' },
      { type: 'text', text: '第二段' },
      { type: 'text', text: '第三段' },
    ]);
    expect(merged.externalMessageId).toBe('m-5');
  });

  it('斜杠命令优先执行且不再分发', async () => {
    const dispatch = jest.fn(async () => {});
    const commandExecutor = jest.fn(async () => true);
    const core = new ChannelIngressCore({
      deduplicator: createDeduplicator(),
      commandExecutor,
    });
    const adapter = makeAdapter();

    const pending = core.ingest(adapter, makeMessage('m-6', '/help'), {
      accountId: 'acc-1',
      dispatch,
    });
    await jest.advanceTimersByTimeAsync(8000);
    await pending;

    expect(commandExecutor).toHaveBeenCalledWith(
      expect.objectContaining({
        channelType: 'telegram',
        accountId: 'acc-1',
        chatId: 'chat-1',
        command: 'help',
      }),
    );
    expect(dispatch).not.toHaveBeenCalled();
  });
});
