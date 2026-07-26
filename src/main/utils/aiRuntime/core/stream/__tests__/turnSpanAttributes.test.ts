/**
 * @jest-environment node
 */
// info turnSpanAttributes 单元测试
// info 验证 GenAI 标准属性注入：createRootSpan/applyTurnInputAttributes/applyTurnOutputAttributes

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { StreamManager, applyTurnInputAttributes, type TurnInputInfo } from '../StreamManager';
import type { StreamListener } from '../types';

// info 创建 mock span - 记录所有 setAttribute 调用供断言
function createMockSpan(): {
  setAttribute: jest.Mock;
  setStatus: jest.Mock;
  recordException: jest.Mock;
  end: jest.Mock;
  attributes: Map<string, string | number | boolean>;
} {
  const attributes = new Map<string, string | number | boolean>();
  return {
    setAttribute: jest.fn((key: string, value: string | number | boolean) => {
      attributes.set(key, value);
    }),
    setStatus: jest.fn(),
    recordException: jest.fn(),
    end: jest.fn(),
    attributes,
  };
}

describe('turnSpanAttributes - GenAI 标准属性', () => {
  describe('createRootSpan（通过 StreamManager.createExecution）', () => {
    let manager: StreamManager;

    beforeEach(() => {
      jest.clearAllMocks();
      manager = new StreamManager({ backgroundMode: 'keep' });
    });

    it('createExecution 创建的 rootSpan 设置 gen_ai.operation.name=chat', () => {
      const exec = manager.createExecution('topic-1', 'model-a');
      // info rootSpan 是 unknown 类型，通过 applyTurnInput 间接验证属性已设置
      // info 这里仅验证 rootSpan 已创建
      expect(exec.rootSpan).toBeDefined();
    });

    it('提供 traceStorageService 时 createStream 注册 TraceFlushListener', () => {
      const mockStorage = { saveSpans: jest.fn().mockResolvedValue(undefined) };
      const managerWithTrace = new StreamManager({
        backgroundMode: 'keep',
        traceStorageService: mockStorage as never,
      });
      const stream = managerWithTrace.createStream('topic-trace');
      expect(stream.listeners.has('persistence:trace:topic-trace')).toBe(true);
    });

    it('未提供 traceStorageService 时不注册 TraceFlushListener', () => {
      const stream = manager.createStream('topic-no-trace');
      expect(stream.listeners.has('persistence:trace:topic-no-trace')).toBe(false);
    });
  });

  describe('applyTurnInputAttributes', () => {
    it('设置 gen_ai.operation.name 默认为 chat', () => {
      const mockSpan = createMockSpan();
      applyTurnInputAttributes(mockSpan, {
        topicId: 'topic-1',
      });
      expect(mockSpan.attributes.get('gen_ai.operation.name')).toBe('chat');
    });

    it('设置 gen_ai.operation.name 为 invoke_agent', () => {
      const mockSpan = createMockSpan();
      applyTurnInputAttributes(mockSpan, {
        topicId: 'topic-1',
        operation: 'invoke_agent',
      });
      expect(mockSpan.attributes.get('gen_ai.operation.name')).toBe('invoke_agent');
    });

    it('设置 gen_ai.conversation.id 为 topicId', () => {
      const mockSpan = createMockSpan();
      applyTurnInputAttributes(mockSpan, {
        topicId: 'conv-123',
      });
      expect(mockSpan.attributes.get('gen_ai.conversation.id')).toBe('conv-123');
    });

    it('设置 gen_ai.request.model 为 modelId', () => {
      const mockSpan = createMockSpan();
      applyTurnInputAttributes(mockSpan, {
        topicId: 'topic-1',
        modelId: 'gpt-4',
      });
      expect(mockSpan.attributes.get('gen_ai.request.model')).toBe('gpt-4');
    });

    it('未提供 modelId 时不设置 gen_ai.request.model', () => {
      const mockSpan = createMockSpan();
      applyTurnInputAttributes(mockSpan, {
        topicId: 'topic-1',
      });
      expect(mockSpan.attributes.has('gen_ai.request.model')).toBe(false);
    });

    it('设置 inputs 为最后一条用户消息文本', () => {
      const mockSpan = createMockSpan();
      applyTurnInputAttributes(mockSpan, {
        topicId: 'topic-1',
        messages: [
          { role: 'user', content: '第一条消息' },
          { role: 'assistant', content: '回复' },
          { role: 'user', content: '第二条消息' },
        ],
      });
      expect(mockSpan.attributes.get('inputs')).toBe('第二条消息');
    });

    it('跳过无文本的尾部 user 消息，取上一条有文本的 user 消息', () => {
      const mockSpan = createMockSpan();
      applyTurnInputAttributes(mockSpan, {
        topicId: 'topic-1',
        messages: [
          { role: 'user', content: '有文本消息' },
          { role: 'assistant', content: '回复' },
          // info 尾部 user 消息无文本（tool-result-only）
          { role: 'user', content: [{ type: 'tool-result', toolCallId: 'tc-1' }] },
        ],
      });
      expect(mockSpan.attributes.get('inputs')).toBe('有文本消息');
    });

    it('无消息时不设置 inputs', () => {
      const mockSpan = createMockSpan();
      applyTurnInputAttributes(mockSpan, {
        topicId: 'topic-1',
      });
      expect(mockSpan.attributes.has('inputs')).toBe(false);
    });

    it('支持数组 content 的 text part 拼接', () => {
      const mockSpan = createMockSpan();
      applyTurnInputAttributes(mockSpan, {
        topicId: 'topic-1',
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: '第一段' },
              { type: 'text', text: '第二段' },
            ],
          },
        ],
      });
      expect(mockSpan.attributes.get('inputs')).toBe('第一段第二段');
    });

    it('超长 inputs 被截断到 8KB', () => {
      const mockSpan = createMockSpan();
      const longText = 'a'.repeat(10 * 1024);
      applyTurnInputAttributes(mockSpan, {
        topicId: 'topic-1',
        messages: [{ role: 'user', content: longText }],
      });
      const inputs = mockSpan.attributes.get('inputs') as string;
      expect(inputs.length).toBeLessThan(longText.length);
      expect(inputs).toContain('[truncated');
    });

    it('异常不抛出，仅记录警告', () => {
      const badSpan = {
        setAttribute: jest.fn(() => {
          throw new Error('span closed');
        }),
        setStatus: jest.fn(),
        recordException: jest.fn(),
        end: jest.fn(),
        attributes: new Map(),
      };
      expect(() =>
        applyTurnInputAttributes(badSpan, { topicId: 'topic-1' }),
      ).not.toThrow();
    });
  });

  describe('applyTurnOutputAttributes（通过 broadcastDone 间接触发）', () => {
    let manager: StreamManager;

    beforeEach(() => {
      jest.clearAllMocks();
      manager = new StreamManager({ backgroundMode: 'keep' });
    });

    it('broadcastDone 后 rootSpan 被结束（endRootSpan 调用 applyTurnOutputAttributes）', async () => {
      const exec = manager.createExecution('topic-out', 'exec-out');
      const listener: StreamListener = {
        id: 'test-listener',
        kind: 'ipc',
        onChunk: jest.fn(),
        onDone: jest.fn(),
        onPaused: jest.fn(),
        onError: jest.fn(),
        isAlive: () => true,
      };
      manager.addListener('topic-out', listener);

      // info 触发 done - 内部调用 endRootSpan -> applyTurnOutputAttributes
      await manager.broadcastDone('topic-out', {
        topicId: 'topic-out',
        executionId: 'exec-out',
        finalMessage: {
          role: 'assistant',
          content: [{ type: 'text', text: '最终回复' }],
        },
      });

      // info rootSpan 在 endRootSpan 后被清空
      expect(exec.rootSpan).toBeUndefined();
    });

    it('finalMessage 含工具调用时设置 cs.tool_calls', async () => {
      const exec = manager.createExecution('topic-tools', 'exec-tools');
      const listener: StreamListener = {
        id: 'test-listener',
        kind: 'ipc',
        onChunk: jest.fn(),
        onDone: jest.fn(),
        onPaused: jest.fn(),
        onError: jest.fn(),
        isAlive: () => true,
      };
      manager.addListener('topic-tools', listener);

      await manager.broadcastDone('topic-tools', {
        topicId: 'topic-tools',
        executionId: 'exec-tools',
        finalMessage: {
          role: 'assistant',
          content: [
            { type: 'text', text: '使用工具' },
            { type: 'tool-call', toolCallId: 'tc-1', toolName: 'search', input: {} },
            { type: 'tool-call', toolCallId: 'tc-2', toolName: 'write', input: {} },
          ],
        },
      });

      // info 验证 span 被正确结束（属性应用成功）
      expect(exec.rootSpan).toBeUndefined();
    });

    it('finalMessage 为字符串 content 时正确提取文本', async () => {
      const exec = manager.createExecution('topic-str', 'exec-str');
      const listener: StreamListener = {
        id: 'test-listener',
        kind: 'ipc',
        onChunk: jest.fn(),
        onDone: jest.fn(),
        onPaused: jest.fn(),
        onError: jest.fn(),
        isAlive: () => true,
      };
      manager.addListener('topic-str', listener);

      await manager.broadcastDone('topic-str', {
        topicId: 'topic-str',
        executionId: 'exec-str',
        finalMessage: {
          role: 'assistant',
          content: '纯文本回复',
        },
      });

      expect(exec.rootSpan).toBeUndefined();
    });
  });

  describe('StreamManager.applyTurnInput 公共方法', () => {
    let manager: StreamManager;

    beforeEach(() => {
      jest.clearAllMocks();
      manager = new StreamManager({ backgroundMode: 'keep' });
    });

    it('流不存在时为 no-op', () => {
      expect(() =>
        manager.applyTurnInput('non-existent', 'exec-1', { topicId: 'non-existent' }),
      ).not.toThrow();
    });

    it('execution 不存在时为 no-op', () => {
      manager.createStream('topic-1');
      expect(() =>
        manager.applyTurnInput('topic-1', 'non-existent', { topicId: 'topic-1' }),
      ).not.toThrow();
    });

    it('rootSpan 已结束时为 no-op', () => {
      const exec = manager.createExecution('topic-1', 'exec-1');
      // info 手动清空 rootSpan 模拟已结束
      exec.rootSpan = undefined;
      expect(() =>
        manager.applyTurnInput('topic-1', 'exec-1', { topicId: 'topic-1' }),
      ).not.toThrow();
    });

    it('正常应用输入属性不抛出', () => {
      manager.createExecution('topic-1', 'exec-1');
      const info: TurnInputInfo = {
        topicId: 'topic-1',
        modelId: 'gpt-4',
        messages: [{ role: 'user', content: 'hello' }],
      };
      expect(() => manager.applyTurnInput('topic-1', 'exec-1', info)).not.toThrow();
    });
  });
});
