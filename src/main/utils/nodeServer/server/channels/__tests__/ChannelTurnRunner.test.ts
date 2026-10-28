/**
 * ChannelTurnRunner 单测：线程模式分流、白名单、提示词与无头策略装配、
 * chat:send 载荷、附件降级、派发失败与策略清理。
 */

import { ChannelAdapter } from '../types';
import type {
  ChannelConfig,
  ChannelHealth,
  ChannelSendResult,
  InboundMessage,
  OutboundContent,
  OutboundMessage,
} from '../types';
import { TELEGRAM_CAPABILITY } from '../types';
import type { BotRuntimeProfile } from '../../../../aiRuntime/ide/chat/botRuntimeCore';
import type { ChannelThreadBinding } from '../threads/channelThreadCore';
import type { ChannelTurnBridgeResult } from '../ChannelTurnEventBridge';
import {
  ChannelTurnRunner,
  buildChannelTurnSystemPrompt,
  resolveChannelThreadMode,
  type ChannelTurnRunnerDeps,
} from '../ChannelTurnRunner';
import { CHANNEL_SECURITY_PROMPT } from '../constants';

/** 测试适配器 */
class FakeAdapter extends ChannelAdapter {
  /** 渠道类型 */
  readonly channelType = 'telegram';
  /** 渠道能力 */
  readonly capabilities = TELEGRAM_CAPABILITY;

  /** 启动 */
  async start(_config: ChannelConfig): Promise<void> {
    return undefined;
  }

  /** 停止 */
  async stop(): Promise<void> {
    return undefined;
  }

  /** 解析入站 */
  async parseInbound(_raw: unknown): Promise<InboundMessage | null> {
    return null;
  }

  /** 发送 */
  async send(_message: OutboundMessage): Promise<ChannelSendResult> {
    return {
      externalMessageId: 'ext-1',
      internalMessageId: 'int-1',
      sentAt: 1,
    };
  }

  /** 更新 */
  async update(
    _internalMessageId: string,
    _content: OutboundContent,
  ): Promise<void> {
    return undefined;
  }

  /** 健康检查 */
  async healthCheck(): Promise<ChannelHealth> {
    return { healthy: true, lastHeartbeatAt: 1 };
  }
}

/** 基础档案 */
function baseProfile(
  overrides: Partial<BotRuntimeProfile> = {},
): BotRuntimeProfile {
  return {
    systemPrompt: '',
    skills: [],
    skillSlugs: [],
    defaultWorkspaceRoot: '',
    workspaceRoots: [],
    allowedUserIds: [],
    model: '',
    agentId: '',
    policy: null,
    ...overrides,
  };
}

/** 基础绑定 */
function makeBinding(): ChannelThreadBinding {
  return {
    key: 'telegram:acc-1:chat-1',
    channelType: 'telegram',
    accountId: 'acc-1',
    externalChatId: 'chat-1',
    threadId: 'thread-1',
    yunaWinId: 'channel-win:telegram:acc-1',
    workspaceRoot: 'C:/userData/yuna-channel-workspaces/telegram_acc-1_chat-1',
    workspaceIdentity: 'folder:c:/userdata/yuna-channel-workspaces/x',
    chatKind: 'direct',
    createdAt: 1,
    lastActiveAt: 1,
    status: 'active',
  };
}

/** 基础入站消息 */
function makeMessage(
  parts: InboundMessage['parts'] = [{ type: 'text', text: '你好' }],
): InboundMessage {
  return {
    channelType: 'telegram',
    externalChatId: 'chat-1',
    externalMessageId: 'msg-1',
    externalUserId: 'u-1',
    senderName: 'User',
    parts,
    receivedAt: 1,
  };
}

/** 测试环境 */
interface TestEnv {
  /** 执行器 */
  runner: ChannelTurnRunner;
  /** 适配器 */
  adapter: FakeAdapter;
  /** RPC 记录 */
  runChatRpcAction: jest.Mock;
  /** 线程解析记录 */
  resolveThread: jest.Mock;
  /** 策略写入记录 */
  setPolicy: jest.Mock;
  /** 策略清理记录 */
  clearPolicy: jest.Mock;
  /** 兜底发送记录 */
  sendFallback: jest.Mock;
  /** 桥接失败记录 */
  bridgeFail: jest.Mock;
}

/** 构造测试环境 */
function makeEnv(options: {
  dispatchOk?: boolean;
  profile?: Partial<BotRuntimeProfile>;
} = {}): TestEnv {
  const adapter = new FakeAdapter();
  const dispatchOk = options.dispatchOk !== false;
  let resolveBridge: (result: ChannelTurnBridgeResult) => void = () => undefined;
  const completion = new Promise<ChannelTurnBridgeResult>((resolve) => {
    resolveBridge = resolve;
  });
  const bridgeFail = jest.fn((message?: string) => {
    resolveBridge({ ok: false, text: message ?? '失败' });
  });
  const runChatRpcAction = jest.fn(
    async (_action: string, _args: unknown[], _yunaWinId: string) => {
      if (dispatchOk) {
        resolveBridge({ ok: true, text: '好的' });
      }
      return dispatchOk
        ? { ok: true }
        : { ok: false, error: 'dispatch-failed' };
    },
  );
  const resolveThread = jest.fn(async () => makeBinding());
  const setPolicy = jest.fn();
  const clearPolicy = jest.fn();
  const sendFallback = jest.fn(async () => undefined);
  const deps: Partial<ChannelTurnRunnerDeps> = {
    resolveProfile: async () => ({ profile: baseProfile(options.profile) }),
    resolveThread,
    runChatRpcAction,
    setHeadlessTurnPolicy: setPolicy,
    clearHeadlessTurnPolicy: clearPolicy,
    createHeadlessGate: async () => () => ({ proceed: true as const }),
    loadAgentSystemPrompt: async () => '',
    createBridge: () => ({
      completion,
      fail: bridgeFail,
    }),
    sendFallback,
  };
  return {
    runner: new ChannelTurnRunner(deps),
    adapter,
    runChatRpcAction,
    resolveThread,
    setPolicy,
    clearPolicy,
    sendFallback,
    bridgeFail,
  };
}

/** 缺省线程模式配置（存量记录未写 threadMode） */
function makeConfig(): ChannelConfig {
  return {
    channelType: 'telegram',
    accountId: 'acc-1',
    enabled: true,
  };
}

/** 基础配置（用于解析优先级测试） */
function baseConfig(): ChannelConfig {
  return { channelType: 'telegram', accountId: 'a', enabled: true };
}

describe('resolveChannelThreadMode', () => {
  it('存量记录未写 threadMode 时默认 thread', () => {
    expect(resolveChannelThreadMode(baseConfig())).toBe('thread');
  });

  it('显式顶层 legacy 保留（回滚/逐账号兼容）', () => {
    expect(
      resolveChannelThreadMode({ ...baseConfig(), threadMode: 'legacy' }),
    ).toBe('legacy');
  });

  it('custom.threadMode 与 thread_mode 可显式切换', () => {
    expect(
      resolveChannelThreadMode({
        ...baseConfig(),
        custom: { threadMode: 'thread' },
      }),
    ).toBe('thread');
    expect(
      resolveChannelThreadMode({
        ...baseConfig(),
        custom: { threadMode: 'legacy' },
      }),
    ).toBe('legacy');
    expect(
      resolveChannelThreadMode({
        ...baseConfig(),
        custom: { thread_mode: 'legacy' },
      }),
    ).toBe('legacy');
  });

  it('bot_meta.threadMode 可显式切换', () => {
    expect(
      resolveChannelThreadMode({
        ...baseConfig(),
        custom: { bot_meta: JSON.stringify({ threadMode: 'thread' }) },
      }),
    ).toBe('thread');
    expect(
      resolveChannelThreadMode({
        ...baseConfig(),
        custom: { bot_meta: JSON.stringify({ threadMode: 'legacy' }) },
      }),
    ).toBe('legacy');
  });

  it('非法值与损坏 bot_meta 回落默认 thread', () => {
    expect(
      resolveChannelThreadMode({
        ...baseConfig(),
        threadMode: 'auto' as unknown as ChannelConfig['threadMode'],
      }),
    ).toBe('thread');
    expect(
      resolveChannelThreadMode({
        ...baseConfig(),
        custom: { bot_meta: '{bad-json' },
      }),
    ).toBe('thread');
  });

  it('字段优先级：顶层 > custom > bot_meta', () => {
    expect(
      resolveChannelThreadMode({
        ...baseConfig(),
        threadMode: 'legacy',
        custom: {
          threadMode: 'thread',
          bot_meta: JSON.stringify({ threadMode: 'thread' }),
        },
      }),
    ).toBe('legacy');
    expect(
      resolveChannelThreadMode({
        ...baseConfig(),
        custom: {
          threadMode: 'legacy',
          bot_meta: JSON.stringify({ threadMode: 'thread' }),
        },
      }),
    ).toBe('legacy');
    expect(
      resolveChannelThreadMode({
        ...baseConfig(),
        custom: {
          thread_mode: 'legacy',
          bot_meta: JSON.stringify({ threadMode: 'thread' }),
        },
      }),
    ).toBe('legacy');
  });
});

describe('runner 分流判定', () => {
  it('缺省配置命中 thread 单轮 runner', () => {
    expect(resolveChannelThreadMode(baseConfig())).toBe('thread');
  });

  it('显式 legacy 保持旧流式链路', () => {
    expect(
      resolveChannelThreadMode({ ...baseConfig(), threadMode: 'legacy' }),
    ).toBe('legacy');
  });
});

describe('ChannelTurnRunner 线程轮次', () => {
  it('默认 thread 配置经 runner 发起 chat:send 并装配策略', async () => {
    const env = makeEnv({
      profile: {
        systemPrompt: '渠道人设',
        allowedUserIds: ['u-1'],
        model: 'model-x',
        agentId: 'agent-1',
        defaultWorkspaceRoot: 'D:/work',
        skills: [{ slug: 's1', name: '技能', content: '技能内容' }],
      },
    });

    const result = await env.runner.run({
      message: makeMessage(),
      config: makeConfig(),
      adapter: env.adapter,
    });

    expect(result.ok).toBe(true);
    expect(env.runChatRpcAction).toHaveBeenCalledTimes(1);
    const [action, args, winId] = env.runChatRpcAction.mock.calls[0] as [
      string,
      [Record<string, unknown>],
      string,
    ];
    expect(action).toBe('chat:send');
    expect(winId).toBe('channel-win:telegram:acc-1');
    expect(args[0].threadId).toBe('thread-1');
    expect(args[0].text).toBe('你好');
    expect(String(args[0].modelText)).toContain('EXTERNAL_UNTRUSTED_CONTENT');
    expect(args[0].modelId).toBe('model-x');
    expect(args[0].featureContext).toEqual({ agentId: 'agent-1' });

    expect(env.setPolicy).toHaveBeenCalledTimes(1);
    const policy = env.setPolicy.mock.calls[0][1] as {
      systemPromptOverride: string;
      suppressAutoContinuation: boolean;
    };
    expect(policy.suppressAutoContinuation).toBe(true);
    expect(policy.systemPromptOverride).toContain('渠道人设');
    expect(policy.systemPromptOverride).toContain(CHANNEL_SECURITY_PROMPT);
    expect(env.clearPolicy).toHaveBeenCalledWith('thread-1');
  });

  it('白名单未命中时不解析线程也不调用模型', async () => {
    const env = makeEnv({
      profile: { allowedUserIds: ['u-2'] },
    });

    const result = await env.runner.run({
      message: makeMessage(),
      config: makeConfig(),
      adapter: env.adapter,
    });

    expect(result).toEqual({ ok: false, reason: 'rejected' });
    expect(env.resolveThread).not.toHaveBeenCalled();
    expect(env.runChatRpcAction).not.toHaveBeenCalled();
  });

  it('无工作区时以空根交给线程服务（回落沙箱）', async () => {
    const env = makeEnv();

    await env.runner.run({
      message: makeMessage(),
      config: makeConfig(),
      adapter: env.adapter,
    });

    const input = env.resolveThread.mock.calls[0][0] as {
      defaultWorkspaceRoot?: string;
      workspaceRoots?: string[];
    };
    expect(input.defaultWorkspaceRoot).toBe('');
    expect(input.workspaceRoots).toEqual([]);
  });

  it('附件缺省时文本降级', async () => {
    const env = makeEnv();

    await env.runner.run({
      message: makeMessage([
        { type: 'text', text: '看图' },
        { type: 'image', url: 'https://example.com/a.png' },
        { type: 'file', url: 'https://example.com/b.pdf', filename: 'b.pdf' },
      ]),
      config: makeConfig(),
      adapter: env.adapter,
    });

    const payload = env.runChatRpcAction.mock.calls[0][1][0] as {
      text: string;
    };
    expect(payload.text).toContain('看图');
    expect(payload.text).toContain('1 张图片');
    expect(payload.text).toContain('b.pdf');
  });

  it('Phase 2b 附件引用转换为轮次可见文本', async () => {
    const env = makeEnv();
    const refs = [
      { kind: 'image_ref', relPath: '.yuna/a.png', sha256: 'x' },
      { kind: 'file_ref', relPath: '.yuna/b.pdf' },
    ];

    await env.runner.run({
      message: {
        ...makeMessage([{ type: 'text', text: '看图' }]),
        rawMetadata: { channelAttachments: refs },
      },
      config: makeConfig(),
      adapter: env.adapter,
    });

    const payload = env.runChatRpcAction.mock.calls[0][1][0] as {
      text: string;
      modelText: string;
    };
    expect(payload.text).toContain('[图片附件: .yuna/a.png]');
    expect(payload.text).toContain('[文件附件: .yuna/b.pdf]');
    expect(payload.modelText).toContain('[图片附件: .yuna/a.png]');
  });

  it('上游已安全包装时不重复包装', async () => {
    const env = makeEnv();
    const wrapped =
      '[SECURITY NOTICE: 以下是来自外部 telegram 渠道用户的消息。]\n' +
      '<<<EXTERNAL_UNTRUSTED_CONTENT boundary="a">>>\n你好';

    await env.runner.run({
      message: makeMessage([{ type: 'text', text: wrapped }]),
      config: makeConfig(),
      adapter: env.adapter,
    });

    const payload = env.runChatRpcAction.mock.calls[0][1][0] as {
      modelText: string;
    };
    expect(payload.modelText).toBe(wrapped);
  });

  it('派发失败走桥接失败并清理策略', async () => {
    const env = makeEnv({ dispatchOk: false });

    const result = await env.runner.run({
      message: makeMessage(),
      config: makeConfig(),
      adapter: env.adapter,
    });

    expect(result.ok).toBe(false);
    expect(env.bridgeFail).toHaveBeenCalledTimes(1);
    expect(env.clearPolicy).toHaveBeenCalledWith('thread-1');
  });
});

describe('buildChannelTurnSystemPrompt', () => {
  it('无自定义人设时优先 Agent 提示并保留技能/工作区/安全策略', () => {
    const prompt = buildChannelTurnSystemPrompt(
      baseProfile({
        agentId: 'agent-1',
        defaultWorkspaceRoot: 'D:/work',
        skills: [{ slug: 's1', name: '技能', content: '技能内容' }],
      }),
      'Agent 人设',
    );

    expect(prompt).toContain('Agent 人设');
    expect(prompt).toContain('技能内容');
    expect(prompt).toContain('D:/work');
    expect(prompt).toContain(CHANNEL_SECURITY_PROMPT);
  });
});
