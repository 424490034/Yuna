/**
 * ChannelCommandCore 测试：/new 线程重建、/compact 真实 chat:send、/help 与 /whoami 身份信息。
 */

import {
  createChannelCommandExecutor,
  detectSlashCommand,
  type ChannelCommandContext,
  type ChannelThreadGateway,
} from '../ChannelCommandCore';
import type { ChannelAdapter } from '../types';
import { TELEGRAM_CAPABILITY } from '../types';

/** 构造最小适配器 */
function makeAdapter(): ChannelAdapter {
  return {
    channelType: 'telegram',
    capabilities: TELEGRAM_CAPABILITY,
    send: jest.fn(async () => ({
      externalMessageId: 'sent',
      internalMessageId: 'sent',
      sentAt: 1,
    })),
  } as unknown as ChannelAdapter;
}

/** 构造命令上下文 */
function makeContext(
  command: ChannelCommandContext['command'],
): ChannelCommandContext {
  return {
    adapter: makeAdapter(),
    channelType: 'telegram',
    accountId: 'acc-1',
    chatId: 'chat-1',
    userId: 'user-1',
    userName: 'Tester',
    command,
  };
}

/** 构造线程网关 */
function makeThreads(): ChannelThreadGateway & {
  reset: jest.Mock;
  resolveOrCreate: jest.Mock;
  getBinding: jest.Mock;
} {
  return {
    reset: jest.fn(async () => ({ threadId: 'thread-new', yunaWinId: 'channel-win' })),
    resolveOrCreate: jest.fn(async () => ({ threadId: 'thread-live', yunaWinId: 'channel-win' })),
    getBinding: jest.fn(() => ({ threadId: 'thread-existing' })),
  };
}

describe('detectSlashCommand', () => {
  it('识别受支持命令并保留参数', () => {
    expect(detectSlashCommand('/new')).toEqual({ command: 'new', args: undefined });
    expect(detectSlashCommand(' /compact now ')).toEqual({ command: 'compact', args: 'now' });
  });

  it('忽略未知命令与普通文本', () => {
    expect(detectSlashCommand('/unknown')).toBeNull();
    expect(detectSlashCommand('hello')).toBeNull();
  });
});

describe('ChannelCommandCore 命令语义', () => {
  it('/new 走线程 reset 并返回新线程 ID', async () => {
    const threads = makeThreads();
    const sent: string[] = [];
    const executor = createChannelCommandExecutor({
      threadService: threads,
      runChatRpcAction: jest.fn(),
      sendText: async (_adapter, _chatId, text) => {
        sent.push(text);
      },
    });

    await expect(executor(makeContext('new'))).resolves.toBe(true);

    expect(threads.reset).toHaveBeenCalledWith({
      channelType: 'telegram',
      accountId: 'acc-1',
      externalChatId: 'chat-1',
    });
    expect(sent.join('\n')).toContain('已创建新会话');
    expect(sent.join('\n')).toContain('thread-new');
  });

  it('/compact 调用真实 chat:send /compact', async () => {
    const threads = makeThreads();
    const runChatRpcAction = jest.fn(async () => ({ ok: true }));
    const sent: string[] = [];
    const executor = createChannelCommandExecutor({
      threadService: threads,
      runChatRpcAction,
      sendText: async (_adapter, _chatId, text) => {
        sent.push(text);
      },
    });

    await executor(makeContext('compact'));

    expect(threads.resolveOrCreate).toHaveBeenCalledTimes(1);
    expect(runChatRpcAction).toHaveBeenCalledWith(
      'chat:send',
      [{ threadId: 'thread-live', text: '/compact' }],
      'channel-win',
    );
    expect(sent.join('\n')).toContain('已发起会话压缩');
  });

  it('/compact 失败时返回明确失败提示', async () => {
    const sent: string[] = [];
    const executor = createChannelCommandExecutor({
      threadService: makeThreads(),
      runChatRpcAction: jest.fn(async () => ({ ok: false, error: 'boom' })),
      sendText: async (_adapter, _chatId, text) => {
        sent.push(text);
      },
    });

    await executor(makeContext('compact'));

    expect(sent.join('\n')).toContain('会话压缩失败');
    expect(sent.join('\n')).not.toContain('已发起会话压缩。');
  });

  it('/help 与 /whoami 携带账号 / 聊天 / 线程信息', async () => {
    const sent: string[] = [];
    const executor = createChannelCommandExecutor({
      threadService: makeThreads(),
      runChatRpcAction: jest.fn(),
      sendText: async (_adapter, _chatId, text) => {
        sent.push(text);
      },
    });

    await executor(makeContext('help'));
    await executor(makeContext('whoami'));

    const output = sent.join('\n');
    expect(output).toContain('/new');
    expect(output).toContain('acc-1');
    expect(output).toContain('chat-1');
    expect(output).toContain('thread-existing');
  });
});
