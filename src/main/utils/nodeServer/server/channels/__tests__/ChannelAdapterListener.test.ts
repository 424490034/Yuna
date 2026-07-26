/**
 * @jest-environment node
 */
// info ChannelAdapterListener 测试 — 验证 IM 渠道流式 sink 行为

import { FlushController } from '../FlushController';
import {
  ChannelAdapterListener,
  createChannelAdapterListener,
  setChannelAdapterResolver,
  type ChannelAdapterResolver,
} from '../ChannelAdapterListener';
import type {
  ChannelAdapter,
  ChannelConfig,
  ChannelCapability,
  ChannelHealth,
  ChannelSendResult,
  ChannelAdapterRegistryEntry,
  OutboundMessage,
} from '../types';
import type {
  StreamChunkPayload,
  StreamDonePayload,
  StreamErrorPayload,
} from '../../../../aiRuntime/core/stream/types';

// info 测试用基础能力声明
const TEST_CAPABILITY: ChannelCapability = {
  supportsImage: false,
  supportsImageOutput: false,
  supportsStreaming: true,
  maxMessageLength: 2000,
  supportsMarkdown: true,
  supportsToolApproval: false,
  supportsFile: false,
  rateLimitPerSecond: 5,
  streamThrottleMs: 1,
};

// info 构造假的渠道适配器
function createFakeAdapter(
  overrides: Partial<{
    channelType: string;
    send: jest.Mock;
    update: jest.Mock;
    onTextUpdate: jest.Mock;
    onStreamComplete: jest.Mock;
    health: ChannelHealth;
  }> = {},
): ChannelAdapter {
  const adapter = {
    channelType: overrides.channelType ?? 'discord',
    capabilities: TEST_CAPABILITY,
    start: jest.fn(),
    stop: jest.fn(),
    parseInbound: jest.fn(),
    send:
      overrides.send ??
      jest.fn().mockResolvedValue({
        externalMessageId: 'ext-1',
        internalMessageId: 'int-1',
        sentAt: 0,
      } satisfies ChannelSendResult),
    update: overrides.update ?? jest.fn().mockResolvedValue(undefined),
    healthCheck:
      jest.fn().mockResolvedValue(
        overrides.health ?? { healthy: true, lastHeartbeatAt: 0 },
      ),
    onInbound: jest.fn(),
    emitInbound: jest.fn(),
    onTextUpdate: overrides.onTextUpdate ?? jest.fn().mockResolvedValue(undefined),
    onStreamComplete:
      overrides.onStreamComplete ?? jest.fn().mockResolvedValue(false),
    onStreamError: jest.fn(),
  };
  return adapter as unknown as ChannelAdapter;
}

// info 构造 text-delta chunk 载荷
function createTextDeltaChunk(
  topicId: string,
  text: string,
): StreamChunkPayload {
  return {
    topicId,
    executionId: 'default',
    chunk: { type: 'text-delta', content: text },
  };
}

// info 构造流完成载荷
function createDonePayload(topicId: string): StreamDonePayload {
  return {
    topicId,
    executionId: 'default',
    finalMessage: { role: 'assistant', content: 'done' } as never,
  };
}

// info 构造流错误载荷
function createErrorPayload(topicId: string, message: string): StreamErrorPayload {
  return {
    topicId,
    executionId: 'default',
    error: new Error(message),
  };
}

// info 等待微任务队列排空（让 void 异步回调完成）
function flushPromises(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

describe('ChannelAdapterListener', () => {
  describe('基础属性', () => {
    test('id 由渠道类型与 chatId 拼接而成', () => {
      const adapter = createFakeAdapter({ channelType: 'slack' });
      const listener = new ChannelAdapterListener({
        adapter,
        topicId: 'chat-1',
        platformChatId: 'im-chat-1',
      });
      expect(listener.id).toBe('channel:slack:im-chat-1');
    });

    test('kind 固定为 channel', () => {
      const adapter = createFakeAdapter();
      const listener = new ChannelAdapterListener({
        adapter,
        topicId: 't1',
        platformChatId: 'c1',
      });
      expect(listener.kind).toBe('channel');
    });
  });

  describe('onChunk 文本累积与节流推送', () => {
    test('累积 text-delta 文本并节流推送到渠道', async () => {
      const onTextUpdate = jest.fn().mockResolvedValue(undefined);
      const adapter = createFakeAdapter({ onTextUpdate });
      const listener = new ChannelAdapterListener({
        adapter,
        topicId: 't1',
        platformChatId: 'c1',
      });

      listener.onChunk(createTextDeltaChunk('t1', 'hello'));
      listener.onChunk(createTextDeltaChunk('t1', ' world'));

      // info 手动触发节流刷写（模拟 FlushController 调度）
      await listener.flushNow();
      await flushPromises();

      expect(onTextUpdate).toHaveBeenCalledWith('c1', 'hello world');
    });

    test('对敏感内容脱敏后再推送', async () => {
      const onTextUpdate = jest.fn().mockResolvedValue(undefined);
      const adapter = createFakeAdapter({ onTextUpdate });
      const listener = new ChannelAdapterListener({
        adapter,
        topicId: 't1',
        platformChatId: 'c1',
      });

      listener.onChunk(
        createTextDeltaChunk('t1', 'key: sk-ant-abcdefghijklmnopqrstuvwxyz123456'),
      );
      await listener.flushNow();
      await flushPromises();

      expect(onTextUpdate).toHaveBeenCalledTimes(1);
      const delivered = onTextUpdate.mock.calls[0][1] as string;
      expect(delivered).toContain('[REDACTED]');
      expect(delivered).not.toContain('sk-ant-');
    });

    test('非 text-delta chunk 不触发推送', async () => {
      const onTextUpdate = jest.fn().mockResolvedValue(undefined);
      const adapter = createFakeAdapter({ onTextUpdate });
      const listener = new ChannelAdapterListener({
        adapter,
        topicId: 't1',
        platformChatId: 'c1',
      });

      listener.onChunk({
        topicId: 't1',
        executionId: 'default',
        chunk: { type: 'tool-call', toolName: 'x', args: {} },
      });
      await listener.flushNow();
      await flushPromises();

      expect(onTextUpdate).not.toHaveBeenCalled();
    });
  });

  describe('onDone 最终投递', () => {
    test('通过 onStreamComplete 投递已脱敏的最终文本', async () => {
      const onStreamComplete = jest.fn().mockResolvedValue(true);
      const adapter = createFakeAdapter({ onStreamComplete });
      const listener = new ChannelAdapterListener({
        adapter,
        topicId: 't1',
        platformChatId: 'c1',
      });

      listener.onChunk(createTextDeltaChunk('t1', 'result: '));
      listener.onChunk(
        createTextDeltaChunk('t1', 'sk-ant-abcdefghijklmnopqrstuvwxyz123456'),
      );
      await listener.onDone(createDonePayload('t1'));

      expect(onStreamComplete).toHaveBeenCalledTimes(1);
      const [chatId, finalText] = onStreamComplete.mock.calls[0];
      expect(chatId).toBe('c1');
      expect(finalText).toContain('[REDACTED]');
      expect(finalText).not.toContain('sk-ant-');
    });

    test('onStreamComplete 返回 false 时降级为 send 投递', async () => {
      const onStreamComplete = jest.fn().mockResolvedValue(false);
      const send = jest.fn().mockResolvedValue({
        externalMessageId: 'e',
        internalMessageId: 'i',
        sentAt: 0,
      });
      const adapter = createFakeAdapter({ onStreamComplete, send });
      const listener = new ChannelAdapterListener({
        adapter,
        topicId: 't1',
        platformChatId: 'c1',
      });

      listener.onChunk(createTextDeltaChunk('t1', 'final answer'));
      await listener.onDone(createDonePayload('t1'));

      expect(send).toHaveBeenCalledTimes(1);
      const outbound: OutboundMessage = send.mock.calls[0][0];
      expect(outbound.externalChatId).toBe('c1');
      expect(outbound.isStreaming).toBe(false);
      expect((outbound.content as { text: string }).text).toBe('final answer');
    });

    test('空文本时不投递任何消息', async () => {
      const onStreamComplete = jest.fn().mockResolvedValue(false);
      const send = jest.fn();
      const adapter = createFakeAdapter({ onStreamComplete, send });
      const listener = new ChannelAdapterListener({
        adapter,
        topicId: 't1',
        platformChatId: 'c1',
      });

      await listener.onDone(createDonePayload('t1'));

      expect(onStreamComplete).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
    });

    test('replyToMessageId 通过 OutboundMessage 透传', async () => {
      const onStreamComplete = jest.fn().mockResolvedValue(false);
      const send = jest.fn().mockResolvedValue({
        externalMessageId: 'e',
        internalMessageId: 'i',
        sentAt: 0,
      });
      const adapter = createFakeAdapter({ onStreamComplete, send });
      const listener = new ChannelAdapterListener({
        adapter,
        topicId: 't1',
        platformChatId: 'c1',
        replyToMessageId: 'msg-999',
      });

      listener.onChunk(createTextDeltaChunk('t1', 'hi'));
      await listener.onDone(createDonePayload('t1'));

      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.calls[0][0].replyToMessageId).toBe('msg-999');
    });

    test('投递异常时不抛出（吞错并记录日志）', async () => {
      const onStreamComplete = jest.fn().mockRejectedValue(new Error('boom'));
      const send = jest.fn().mockRejectedValue(new Error('also boom'));
      const adapter = createFakeAdapter({ onStreamComplete, send });
      const listener = new ChannelAdapterListener({
        adapter,
        topicId: 't1',
        platformChatId: 'c1',
      });

      listener.onChunk(createTextDeltaChunk('t1', 'hi'));
      await expect(listener.onDone(createDonePayload('t1'))).resolves.toBeUndefined();
    });
  });

  describe('onError 错误投递', () => {
    test('默认投递 Error: 消息', async () => {
      const send = jest.fn().mockResolvedValue({
        externalMessageId: 'e',
        internalMessageId: 'i',
        sentAt: 0,
      });
      const adapter = createFakeAdapter({ send });
      const listener = new ChannelAdapterListener({
        adapter,
        topicId: 't1',
        platformChatId: 'c1',
      });

      await listener.onError(createErrorPayload('t1', 'network down'));

      expect(send).toHaveBeenCalledTimes(1);
      const outbound: OutboundMessage = send.mock.calls[0][0];
      expect((outbound.content as { text: string }).text).toContain('network down');
    });

    test('suppressErrorMessage 为 true 时跳过错误投递', async () => {
      const send = jest.fn();
      const adapter = createFakeAdapter({ send });
      const listener = new ChannelAdapterListener({
        adapter,
        topicId: 't1',
        platformChatId: 'c1',
        suppressErrorMessage: true,
      });

      await listener.onError(createErrorPayload('t1', 'fail'));

      expect(send).not.toHaveBeenCalled();
    });

    test('投递错误时透传 replyToMessageId', async () => {
      const send = jest.fn().mockResolvedValue({
        externalMessageId: 'e',
        internalMessageId: 'i',
        sentAt: 0,
      });
      const adapter = createFakeAdapter({ send });
      const listener = new ChannelAdapterListener({
        adapter,
        topicId: 't1',
        platformChatId: 'c1',
        replyToMessageId: 'orig-msg',
      });

      await listener.onError(createErrorPayload('t1', 'x'));

      expect(send.mock.calls[0][0].replyToMessageId).toBe('orig-msg');
    });
  });

  describe('onPaused 暂停投递', () => {
    test('投递带停止标记的最终文本', async () => {
      const onStreamComplete = jest.fn().mockResolvedValue(false);
      const send = jest.fn().mockResolvedValue({
        externalMessageId: 'e',
        internalMessageId: 'i',
        sentAt: 0,
      });
      const adapter = createFakeAdapter({ onStreamComplete, send });
      const listener = new ChannelAdapterListener({
        adapter,
        topicId: 't1',
        platformChatId: 'c1',
      });

      listener.onChunk(createTextDeltaChunk('t1', 'partial'));
      await listener.onPaused(createDonePayload('t1'));

      expect(send).toHaveBeenCalledTimes(1);
      const text = (send.mock.calls[0][0].content as { text: string }).text;
      expect(text).toContain('partial');
      expect(text).toContain('stopped');
    });

    test('空文本时不投递', async () => {
      const onStreamComplete = jest.fn();
      const send = jest.fn();
      const adapter = createFakeAdapter({ onStreamComplete, send });
      const listener = new ChannelAdapterListener({
        adapter,
        topicId: 't1',
        platformChatId: 'c1',
      });

      await listener.onPaused(createDonePayload('t1'));

      expect(onStreamComplete).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
    });
  });

  describe('isAlive 健康状态', () => {
    test('初始为 true', () => {
      const adapter = createFakeAdapter();
      const listener = new ChannelAdapterListener({
        adapter,
        topicId: 't1',
        platformChatId: 'c1',
      });
      expect(listener.isAlive()).toBe(true);
    });

    test('适配器不健康后 isAlive 返回 false', async () => {
      const adapter = createFakeAdapter({
        health: { healthy: false, lastHeartbeatAt: 0 },
      });
      const listener = new ChannelAdapterListener({
        adapter,
        topicId: 't1',
        platformChatId: 'c1',
      });
      // info 触发健康检查后下个 tick 状态应变为 false
      await flushPromises();
      await flushPromises();
      expect(listener.isAlive()).toBe(false);
    });
  });

  describe('replyToMessageId 推送流式更新', () => {
    test('onStreamComplete 接收 replyToMessageId 时调用 sendMessage', async () => {
      // info 当 onStreamComplete 返回 false 时，回退到 send，并透传 replyToMessageId
      const onStreamComplete = jest.fn().mockResolvedValue(false);
      const send = jest.fn().mockResolvedValue({
        externalMessageId: 'e',
        internalMessageId: 'i',
        sentAt: 0,
      });
      const adapter = createFakeAdapter({ onStreamComplete, send });
      const listener = new ChannelAdapterListener({
        adapter,
        topicId: 't1',
        platformChatId: 'c1',
        replyToMessageId: 'reply-target',
      });

      listener.onChunk(createTextDeltaChunk('t1', 'final'));
      await listener.onDone(createDonePayload('t1'));

      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.calls[0][0].replyToMessageId).toBe('reply-target');
    });
  });

  describe('createChannelAdapterListener 工厂函数', () => {
    // info 构造注入用的 resolver（命中时返回 entry，未命中返回 undefined）
    function makeResolver(
      entry: ChannelAdapterRegistryEntry | undefined,
    ): ChannelAdapterResolver & { calls: string[] } {
      const calls: string[] = [];
      return {
        calls,
        resolve(channelId: string) {
          calls.push(channelId);
          return entry;
        },
      };
    }

    test('channelId 命中已注册适配器时构造 listener', () => {
      // info 模拟 resolver 命中
      const adapter = createFakeAdapter({ channelType: 'discord' });
      const entry: ChannelAdapterRegistryEntry = {
        adapter,
        config: {} as ChannelConfig,
        startedAt: 0,
      };
      const resolver = makeResolver(entry);

      const listener = createChannelAdapterListener(
        'discord:acc-1',
        {
          topicId: 'topic-1',
          platformChatId: 'im-chat-1',
          replyToMessageId: 'msg-1',
        },
        resolver,
      );

      // info resolver 收到 channelId
      expect(resolver.calls).toEqual(['discord:acc-1']);
      // info id 由 adapter.channelType + platformChatId 派生
      expect(listener.id).toBe('channel:discord:im-chat-1');
      expect(listener.kind).toBe('channel');

      listener.dispose();
    });

    test('透传 sessionConfig 中的 replyToMessageId 与 suppressErrorMessage', async () => {
      const send = jest.fn().mockResolvedValue({
        externalMessageId: 'e',
        internalMessageId: 'i',
        sentAt: 0,
      });
      const adapter = createFakeAdapter({ send });
      const entry: ChannelAdapterRegistryEntry = {
        adapter,
        config: {} as ChannelConfig,
        startedAt: 0,
      };
      const resolver = makeResolver(entry);

      const listener = createChannelAdapterListener(
        'slack:acc-2',
        {
          topicId: 't2',
          platformChatId: 'c2',
          replyToMessageId: 'orig-msg',
          suppressErrorMessage: true,
        },
        resolver,
      );

      // info suppressErrorMessage 生效 —— onError 应跳过投递
      await listener.onError(createErrorPayload('t2', 'boom'));
      expect(send).not.toHaveBeenCalled();

      listener.dispose();
    });

    test('未注册的 channelId 抛错（fail-fast）', () => {
      // info resolver 命中 undefined → 工厂应抛错
      const resolver = makeResolver(undefined);

      expect(() =>
        createChannelAdapterListener(
          'unknown:acc',
          { topicId: 't3', platformChatId: 'c3' },
          resolver,
        ),
      ).toThrow(/渠道未注册或未启动/);
    });

    test('传入自定义 FlushController 时被复用', async () => {
      const onTextUpdate = jest.fn().mockResolvedValue(undefined);
      const adapter = createFakeAdapter({ onTextUpdate });
      const entry: ChannelAdapterRegistryEntry = {
        adapter,
        config: {} as ChannelConfig,
        startedAt: 0,
      };
      const resolver = makeResolver(entry);

      // info 用真实 FlushController 验证透传
      const spy = jest.fn().mockResolvedValue(undefined);
      const controller = new FlushController(spy);
      const listener = createChannelAdapterListener(
        'qq:acc-3',
        {
          topicId: 't4',
          platformChatId: 'c4',
          flushController: controller,
        },
        resolver,
      );

      listener.onChunk(createTextDeltaChunk('t4', 'hello'));
      await listener.flushNow();
      await flushPromises();

      // info 自定义控制器的 doFlush (spy) 应被调用
      expect(spy).toHaveBeenCalled();

      listener.dispose();
    });

    test('未注入任何 resolver 时抛错（fail-fast）', () => {
      // info 既不传 resolver 参数，也未通过 setChannelAdapterResolver 注入
      // info 先确保默认 resolver 为空（其他测试可能注入过）
      setChannelAdapterResolver(undefined);

      expect(() =>
        createChannelAdapterListener(
          'any:acc',
          { topicId: 't5', platformChatId: 'c5' },
        ),
      ).toThrow(/未注入 ChannelAdapterResolver/);
    });

    test('setChannelAdapterResolver 注入的默认 resolver 被使用', () => {
      const adapter = createFakeAdapter({ channelType: 'telegram' });
      const entry: ChannelAdapterRegistryEntry = {
        adapter,
        config: {} as ChannelConfig,
        startedAt: 0,
      };
      const defaultResolver: ChannelAdapterResolver = {
        resolve: jest.fn().mockReturnValue(entry),
      };

      // info 注入默认 resolver
      setChannelAdapterResolver(defaultResolver);

      try {
        // info 不显式传 resolver 参数，工厂应使用默认 resolver
        const listener = createChannelAdapterListener('telegram:acc-4', {
          topicId: 't6',
          platformChatId: 'c6',
        });
        expect(defaultResolver.resolve).toHaveBeenCalledWith('telegram:acc-4');
        expect(listener.id).toBe('channel:telegram:c6');
        listener.dispose();
      } finally {
        // info 测试后清理默认 resolver，避免污染其他测试
        setChannelAdapterResolver(undefined);
      }
    });
  });
});
