/**
 * schedulerChannelPush 单测：目标去重/过滤、跳过、未运行与发送失败。
 */

import { listPushTargets, pushSchedulerReport } from '../schedulerChannelPush';
import type { ChannelAdapter, OutboundMessage } from '../../channels/types';
import type { ChannelThreadBinding } from '../../channels/threads/channelThreadCore';

/** 构造绑定 */
function makeBinding(patch: Partial<ChannelThreadBinding> = {}): ChannelThreadBinding {
  return {
    key: 'onebot:acc:group:1',
    channelType: 'onebot',
    accountId: 'acc',
    externalChatId: 'group:1',
    threadId: 'thread-1',
    yunaWinId: 'channel-win:onebot:acc',
    workspaceRoot: 'D:/work/demo',
    workspaceIdentity: 'folder:d:/work/demo',
    chatKind: 'group',
    createdAt: 0,
    lastActiveAt: 0,
    status: 'active',
    ...patch,
  };
}

/** 构造可发送适配器 */
function makeAdapter(send: (message: OutboundMessage) => Promise<unknown>): ChannelAdapter {
  return { send } as unknown as ChannelAdapter;
}

describe('listPushTargets', () => {
  it('按会话去重并只保留运行中适配器', () => {
    const options = listPushTargets({
      listBindings: () => [
        makeBinding(),
        makeBinding(),
        makeBinding({ channelType: 'telegram', accountId: 'tg', externalChatId: '42' }),
      ],
      getAdapter: (channelType) =>
        channelType === 'onebot' ? makeAdapter(async () => undefined) : undefined,
    });
    expect(options).toHaveLength(1);
    expect(options[0].label).toBe('QQ (OneBot) · 群聊 · group:1');
  });
});

describe('pushSchedulerReport', () => {
  it('无目标或空文本时跳过', async () => {
    expect(await pushSchedulerReport({ target: null, text: 'x' })).toEqual({
      status: 'skipped',
    });
    expect(
      await pushSchedulerReport({
        target: { channelType: 'onebot', accountId: 'acc', externalChatId: 'group:1' },
        text: '  ',
      }),
    ).toEqual({ status: 'skipped' });
  });

  it('渠道未运行时返回失败', async () => {
    const result = await pushSchedulerReport({
      target: { channelType: 'onebot', accountId: 'acc', externalChatId: 'group:1' },
      text: '日报',
      deps: { listBindings: () => [], getAdapter: () => undefined },
    });
    expect(result).toEqual({ status: 'failed', error: '渠道未运行' });
  });

  it('发送成功并标记绕过安静时段', async () => {
    const sent: OutboundMessage[] = [];
    const result = await pushSchedulerReport({
      target: { channelType: 'onebot', accountId: 'acc', externalChatId: 'group:1' },
      text: '日报',
      deps: {
        listBindings: () => [],
        getAdapter: () =>
          makeAdapter(async (message) => {
            sent.push(message);
          }),
      },
    });
    expect(result).toEqual({ status: 'sent' });
    expect(sent[0]).toMatchObject({
      externalChatId: 'group:1',
      content: { type: 'text', text: '日报' },
      isStreaming: false,
      bypassQuietHours: true,
      suppressVoice: true,
    });
  });

  it('发送抛错时返回失败原因', async () => {
    const result = await pushSchedulerReport({
      target: { channelType: 'onebot', accountId: 'acc', externalChatId: 'group:1' },
      text: '日报',
      deps: {
        listBindings: () => [],
        getAdapter: () =>
          makeAdapter(async () => {
            throw new Error('network down');
          }),
      },
    });
    expect(result).toEqual({ status: 'failed', error: 'network down' });
  });
});
