/**
 * ChannelCommandCore 测试：/new 线程重建、/compact 真实 chat:send、/help 与 /whoami 身份信息。
 */

import {
  createChannelCommandExecutor,
  detectSlashCommand,
  type ChannelCommandContext,
  type ChannelCommandDeps,
  type ChannelThreadGateway,
} from '../ChannelCommandCore';
import type { ChannelAdapter, ChannelConfig } from '../types';
import { TELEGRAM_CAPABILITY } from '../types';
import { normalizeCommandText } from '../qqCommandCore';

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
    healthCheck: jest.fn(async () => ({ healthy: true, lastHeartbeatAt: 1 })),
  } as unknown as ChannelAdapter;
}

/** 构造命令上下文 */
function makeContext(
  command: ChannelCommandContext['command'],
  overrides: Partial<ChannelCommandContext> = {},
): ChannelCommandContext {
  return {
    adapter: makeAdapter(),
    channelType: 'telegram',
    accountId: 'acc-1',
    chatId: 'chat-1',
    userId: 'user-1',
    userName: 'Tester',
    command,
    ...overrides,
  };
}

/** 构造 QQ 渠道配置 */
function makeQqConfig(meta: Record<string, unknown> = {}, extraCustom: Record<string, string> = {}): ChannelConfig {
  return {
    channelType: 'qq',
    accountId: 'acc-1',
    enabled: true,
    custom: {
      bot_meta: JSON.stringify(meta),
      ...extraCustom,
    },
  };
}

/** 构造 OneBot 渠道配置 */
function makeOneBotConfig(onebot: Record<string, unknown>, meta: Record<string, unknown> = {}): ChannelConfig {
  return {
    channelType: 'onebot',
    accountId: 'acc-1',
    enabled: true,
    custom: {
      bot_meta: JSON.stringify(meta),
      onebot_config: JSON.stringify(onebot),
    },
  };
}

/** 构造文本收集器 */
function makeSendText(sent: string[]): ChannelCommandDeps['sendText'] {
  return async (_adapter, _chatId, text) => {
    sent.push(text);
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

describe('QQ / OneBot 扩展命令识别', () => {
  it('识别新命令并保留参数', () => {
    expect(detectSlashCommand('/model gpt-5')).toEqual({ command: 'model', args: 'gpt-5' });
    expect(detectSlashCommand('/stop')).toEqual({ command: 'stop', args: undefined });
    expect(detectSlashCommand('/bot-status')).toEqual({ command: 'bot-status', args: undefined });
    expect(detectSlashCommand('/bot-ping')).toEqual({ command: 'bot-ping', args: undefined });
    expect(detectSlashCommand('/bot-help')).toEqual({ command: 'bot-help', args: undefined });
  });

  it('容忍 QQ 官方 at 段、@数字 与 @全体成员 前导', () => {
    expect(detectSlashCommand('<@!123456> /bot-status')).toEqual({ command: 'bot-status', args: undefined });
    expect(detectSlashCommand('<@!A1B2C3> /bot-status')).toEqual({ command: 'bot-status', args: undefined });
    expect(detectSlashCommand('@123456   /bot-ping')).toEqual({ command: 'bot-ping', args: undefined });
    expect(detectSlashCommand('@全体成员 /bot-help')).toEqual({ command: 'bot-help', args: undefined });
  });

  it('别名仅在后续为斜杠命令时剥离', () => {
    expect(normalizeCommandText('小云 /bot-ping', ['小云'])).toBe('/bot-ping');
    expect(normalizeCommandText('小云 你好', ['小云'])).toBe('小云 你好');
  });
});

describe('QQ / OneBot 扩展命令执行', () => {
  it('/model 缺少参数时返回用法提示且不写配置', async () => {
    const sent: string[] = [];
    const saveBotModel = jest.fn(async () => ({ ok: true }));
    const executor = createChannelCommandExecutor({
      threadService: makeThreads(),
      runChatRpcAction: jest.fn(),
      sendText: makeSendText(sent),
      loadChannelConfig: jest.fn(async () => makeQqConfig({ ownerIds: ['owner-1'] })),
      saveBotModel,
    });

    await expect(
      executor(makeContext('model', { channelType: 'qq', userId: 'owner-1', args: '' })),
    ).resolves.toBe(true);

    expect(saveBotModel).not.toHaveBeenCalled();
    expect(sent.join('\n')).toContain('/model <');
  });

  it('/model 对 guest 返回权限拒绝且不写配置', async () => {
    const sent: string[] = [];
    const saveBotModel = jest.fn(async () => ({ ok: true }));
    const executor = createChannelCommandExecutor({
      threadService: makeThreads(),
      runChatRpcAction: jest.fn(),
      sendText: makeSendText(sent),
      loadChannelConfig: jest.fn(async () => makeQqConfig({ ownerIds: ['owner-1'] })),
      saveBotModel,
    });

    await executor(makeContext('model', { channelType: 'qq', userId: 'guest-1', args: 'gpt-5' }));

    expect(saveBotModel).not.toHaveBeenCalled();
    expect(sent.join('\n')).toContain('权限不足');
  });

  it('/model 允许 owner 且写入 bot_meta.model', async () => {
    const sent: string[] = [];
    const saveBotModel = jest.fn(async () => ({ ok: true }));
    const executor = createChannelCommandExecutor({
      threadService: makeThreads(),
      runChatRpcAction: jest.fn(),
      sendText: makeSendText(sent),
      loadChannelConfig: jest.fn(async () => makeQqConfig({ ownerIds: ['owner-1'] })),
      saveBotModel,
    });

    await executor(makeContext('model', { channelType: 'qq', userId: 'owner-1', args: 'gpt-5' }));

    expect(saveBotModel).toHaveBeenCalledWith({
      channelType: 'qq',
      accountId: 'acc-1',
      model: 'gpt-5',
    });
    expect(sent.join('\n')).toContain('已切换模型');
    expect(sent.join('\n')).toContain('gpt-5');
  });

  it('/model 允许 admin 且 OneBot 角色取自 onebot_config', async () => {
    const sent: string[] = [];
    const saveBotModel = jest.fn(async () => ({ ok: true }));
    const executor = createChannelCommandExecutor({
      threadService: makeThreads(),
      runChatRpcAction: jest.fn(),
      sendText: makeSendText(sent),
      loadChannelConfig: jest.fn(async () =>
        makeOneBotConfig({ ownerIds: ['ob-owner'], adminIds: ['ob-admin'] }),
      ),
      saveBotModel,
    });

    await executor(makeContext('model', { channelType: 'onebot', userId: 'ob-admin', args: 'qwen-max' }));

    expect(saveBotModel).toHaveBeenCalledWith({
      channelType: 'onebot',
      accountId: 'acc-1',
      model: 'qwen-max',
    });
    expect(sent.join('\n')).toContain('已切换模型');
  });

  it('/model 写入失败时返回失败提示', async () => {
    const sent: string[] = [];
    const executor = createChannelCommandExecutor({
      threadService: makeThreads(),
      runChatRpcAction: jest.fn(),
      sendText: makeSendText(sent),
      loadChannelConfig: jest.fn(async () => makeQqConfig({ ownerIds: ['owner-1'] })),
      saveBotModel: jest.fn(async () => ({ ok: false, error: 'db-down' })),
    });

    await executor(makeContext('model', { channelType: 'qq', userId: 'owner-1', args: 'gpt-5' }));

    expect(sent.join('\n')).toContain('模型切换失败');
    expect(sent.join('\n')).toContain('db-down');
  });

  it('/stop 对 guest 返回权限拒绝且不触发 abort', async () => {
    const sent: string[] = [];
    const runChatRpcAction = jest.fn(async () => ({ ok: true }));
    const executor = createChannelCommandExecutor({
      threadService: makeThreads(),
      runChatRpcAction,
      sendText: makeSendText(sent),
      loadChannelConfig: jest.fn(async () => makeQqConfig({ ownerIds: ['owner-1'] })),
      saveBotModel: jest.fn(async () => ({ ok: true })),
    });

    await executor(makeContext('stop', { channelType: 'qq', userId: 'guest-1' }));

    expect(runChatRpcAction).not.toHaveBeenCalled();
    expect(sent.join('\n')).toContain('权限不足');
  });

  it('/stop 对 owner 触发 chat:abort', async () => {
    const sent: string[] = [];
    const threads = makeThreads();
    threads.getBinding.mockReturnValue({ threadId: 'thread-existing', yunaWinId: 'channel-win' });
    const runChatRpcAction = jest.fn(async () => ({ ok: true }));
    const executor = createChannelCommandExecutor({
      threadService: threads,
      runChatRpcAction,
      sendText: makeSendText(sent),
      loadChannelConfig: jest.fn(async () => makeQqConfig({ ownerIds: ['owner-1'] })),
      saveBotModel: jest.fn(async () => ({ ok: true })),
    });

    await executor(makeContext('stop', { channelType: 'qq', userId: 'owner-1' }));

    expect(runChatRpcAction).toHaveBeenCalledWith('chat:abort', ['thread-existing'], 'channel-win');
    expect(sent.join('\n')).toContain('已请求中止');
  });

  it('/stop 无绑定会话时提示当前没有进行中的会话', async () => {
    const sent: string[] = [];
    const threads = makeThreads();
    threads.getBinding.mockReturnValue(null);
    const runChatRpcAction = jest.fn(async () => ({ ok: true }));
    const executor = createChannelCommandExecutor({
      threadService: threads,
      runChatRpcAction,
      sendText: makeSendText(sent),
      loadChannelConfig: jest.fn(async () => makeQqConfig({ ownerIds: ['owner-1'] })),
      saveBotModel: jest.fn(async () => ({ ok: true })),
    });

    await executor(makeContext('stop', { channelType: 'qq', userId: 'owner-1' }));

    expect(runChatRpcAction).not.toHaveBeenCalled();
    expect(sent.join('\n')).toContain('没有进行中的会话');
  });

  it('/bot-status 返回连接态、模型与白名单摘要', async () => {
    const sent: string[] = [];
    const adapter = makeAdapter();
    (adapter.healthCheck as jest.Mock).mockResolvedValue({ healthy: true, lastHeartbeatAt: 1 });
    const executor = createChannelCommandExecutor({
      threadService: makeThreads(),
      runChatRpcAction: jest.fn(),
      sendText: makeSendText(sent),
      loadChannelConfig: jest.fn(async () =>
        makeQqConfig(
          { model: 'gpt-5', ownerIds: ['owner-1'], adminIds: ['admin-1'], allowed_user_ids: ['u1', 'u2'] },
          { qq_access: JSON.stringify({ c2c: 'open', group: 'allowlist' }) },
        ),
      ),
      saveBotModel: jest.fn(async () => ({ ok: true })),
    });

    await executor(makeContext('bot-status', { channelType: 'qq', userId: 'guest-1', adapter }));

    const output = sent.join('\n');
    expect(output).toContain('在线');
    expect(output).toContain('gpt-5');
    expect(output).toContain('白名单');
    expect(output).toContain('open');
    expect(output).toContain('allowlist');
  });

  it('/bot-ping 使用收到消息时间戳计算延迟', async () => {
    const sent: string[] = [];
    const executor = createChannelCommandExecutor({
      threadService: makeThreads(),
      runChatRpcAction: jest.fn(),
      sendText: makeSendText(sent),
      loadChannelConfig: jest.fn(async () => makeQqConfig()),
      saveBotModel: jest.fn(async () => ({ ok: true })),
      now: () => 2000,
    });

    await executor(makeContext('bot-ping', { channelType: 'onebot', receivedAt: 1750 }));

    expect(sent.join('\n')).toContain('250 ms');
  });

  it('/bot-help 返回扩展命令清单', async () => {
    const sent: string[] = [];
    const executor = createChannelCommandExecutor({
      threadService: makeThreads(),
      runChatRpcAction: jest.fn(),
      sendText: makeSendText(sent),
      loadChannelConfig: jest.fn(async () => makeQqConfig()),
      saveBotModel: jest.fn(async () => ({ ok: true })),
    });

    await executor(makeContext('bot-help', { channelType: 'qq' }));

    const output = sent.join('\n');
    expect(output).toContain('/model');
    expect(output).toContain('/stop');
    expect(output).toContain('/bot-status');
    expect(output).toContain('/bot-ping');
    expect(output).toContain('/bot-help');
  });

  it('/help 在检索开启时包含 /找，关闭时不包含', async () => {
    const runHelp = async (onebot: Record<string, unknown>): Promise<string> => {
      const sent: string[] = [];
      const executor = createChannelCommandExecutor({
        threadService: makeThreads(),
        runChatRpcAction: jest.fn(),
        sendText: makeSendText(sent),
        loadChannelConfig: jest.fn(async () => makeOneBotConfig(onebot)),
        saveBotModel: jest.fn(async () => ({ ok: true })),
      });
      await executor(makeContext('help', { channelType: 'onebot' }));
      return sent.join('\n');
    };

    expect(await runHelp({ historySearchEnabled: true })).toContain('/找');
    expect(await runHelp({})).not.toContain('/找');
  });

  it('/bot-help 在检索与审批开启时包含 /找 与审批指令', async () => {
    const sent: string[] = [];
    const executor = createChannelCommandExecutor({
      threadService: makeThreads(),
      runChatRpcAction: jest.fn(),
      sendText: makeSendText(sent),
      loadChannelConfig: jest.fn(async () =>
        makeOneBotConfig({ historySearchEnabled: true, approvalRelayEnabled: true }),
      ),
      saveBotModel: jest.fn(async () => ({ ok: true })),
    });

    await executor(makeContext('bot-help', { channelType: 'onebot' }));

    const output = sent.join('\n');
    expect(output).toContain('/找');
    expect(output).toContain('/approve');
    expect(output).toContain('/deny');
    expect(output).toContain('/answer');
  });

  it('非 QQ / OneBot 渠道不处理扩展命令', async () => {
    const sent: string[] = [];
    const executor = createChannelCommandExecutor({
      threadService: makeThreads(),
      runChatRpcAction: jest.fn(),
      sendText: makeSendText(sent),
      loadChannelConfig: jest.fn(async () => null),
      saveBotModel: jest.fn(async () => ({ ok: true })),
    });

    await expect(
      executor(makeContext('model', { channelType: 'telegram', args: 'gpt-5' })),
    ).resolves.toBe(false);
    expect(sent).toHaveLength(0);
  });
});
