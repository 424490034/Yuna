/**
 * @jest-environment node
 */
// info TemporaryChatBackend 测试
// info 验证内存临时聊天的创建、消息追加、获取和清除

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import {
  TemporaryChatBackend,
  type PersistAssistantInput,
} from '../TemporaryChatBackend';

describe('TemporaryChatBackend', () => {
  beforeEach(() => {
    // info 每个测试前清空静态 Map，避免测试间状态泄漏
    TemporaryChatBackend.__clearAllForTests();
  });

  describe('静态方法 - 话题管理', () => {
    it('createTopic 创建新话题', () => {
      TemporaryChatBackend.createTopic('temp-1');
      expect(TemporaryChatBackend.hasTopic('temp-1')).toBe(true);
    });

    it('createTopic 幂等 - 重复调用不覆盖已有消息', () => {
      TemporaryChatBackend.createTopic('temp-1');
      TemporaryChatBackend.appendMessage('temp-1', {
        role: 'user',
        content: 'hello',
        status: 'complete',
      });
      // info 重复创建不应清空已有消息
      TemporaryChatBackend.createTopic('temp-1');
      expect(TemporaryChatBackend.getMessages('temp-1')).toHaveLength(1);
    });

    it('hasTopic 未注册的话题返回 false', () => {
      expect(TemporaryChatBackend.hasTopic('unknown')).toBe(false);
    });

    it('clearTopic 清除话题及消息', () => {
      TemporaryChatBackend.createTopic('temp-1');
      TemporaryChatBackend.appendMessage('temp-1', {
        role: 'user',
        content: 'hello',
        status: 'complete',
      });
      TemporaryChatBackend.clearTopic('temp-1');
      expect(TemporaryChatBackend.hasTopic('temp-1')).toBe(false);
      expect(TemporaryChatBackend.getMessages('temp-1')).toEqual([]);
    });

    it('clearTopic 清除不存在的话题不报错', () => {
      expect(() => TemporaryChatBackend.clearTopic('unknown')).not.toThrow();
    });
  });

  describe('静态方法 - 消息追加', () => {
    it('appendMessage 追加消息到话题', () => {
      TemporaryChatBackend.createTopic('temp-1');
      const msg = TemporaryChatBackend.appendMessage('temp-1', {
        role: 'user',
        content: 'hello',
        status: 'complete',
      });
      expect(msg.id).toBeDefined();
      expect(msg.topicId).toBe('temp-1');
      expect(msg.role).toBe('user');
      expect(msg.content).toBe('hello');
      expect(msg.status).toBe('complete');
      expect(msg.createdAt).toBeGreaterThan(0);
    });

    it('appendMessage 追加多条消息保持顺序', () => {
      TemporaryChatBackend.createTopic('temp-1');
      TemporaryChatBackend.appendMessage('temp-1', {
        role: 'user',
        content: 'first',
        status: 'complete',
      });
      TemporaryChatBackend.appendMessage('temp-1', {
        role: 'assistant',
        content: 'second',
        status: 'complete',
        modelId: 'test-model',
      });
      const messages = TemporaryChatBackend.getMessages('temp-1');
      expect(messages).toHaveLength(2);
      expect(messages[0].content).toBe('first');
      expect(messages[1].content).toBe('second');
      expect(messages[1].modelId).toBe('test-model');
    });

    it('appendMessage 对不存在的话题抛出错误', () => {
      expect(() =>
        TemporaryChatBackend.appendMessage('unknown', {
          role: 'user',
          content: 'hello',
          status: 'complete',
        }),
      ).toThrow(/临时话题不存在/);
    });

    it('appendMessage 携带 parts 字段', () => {
      TemporaryChatBackend.createTopic('temp-1');
      const parts = [{ type: 'text' as const, text: 'structured content' }];
      const msg = TemporaryChatBackend.appendMessage('temp-1', {
        role: 'assistant',
        content: 'content',
        parts,
        status: 'complete',
      });
      expect(msg.parts).toEqual(parts);
    });
  });

  describe('静态方法 - 消息获取', () => {
    it('getMessages 未注册话题返回空数组', () => {
      expect(TemporaryChatBackend.getMessages('unknown')).toEqual([]);
    });

    it('getMessages 返回话题内所有消息', () => {
      TemporaryChatBackend.createTopic('temp-1');
      TemporaryChatBackend.appendMessage('temp-1', {
        role: 'user',
        content: 'a',
        status: 'complete',
      });
      TemporaryChatBackend.appendMessage('temp-1', {
        role: 'assistant',
        content: 'b',
        status: 'complete',
      });
      const messages = TemporaryChatBackend.getMessages('temp-1');
      expect(messages).toHaveLength(2);
    });
  });

  describe('实例方法', () => {
    it('构造函数绑定 topicId 和 modelId', () => {
      TemporaryChatBackend.createTopic('temp-1');
      const backend = new TemporaryChatBackend({
        topicId: 'temp-1',
        modelId: 'custom-model',
      });
      expect(backend.kind).toBe('temp');
      expect(backend.hasTopic()).toBe(true);
    });

    it('实例 appendMessage 委托给静态方法', () => {
      TemporaryChatBackend.createTopic('temp-1');
      const backend = new TemporaryChatBackend({ topicId: 'temp-1' });
      const msg = backend.appendMessage({
        role: 'user',
        content: 'hello',
        status: 'complete',
      });
      expect(msg.id).toBeDefined();
      expect(backend.getMessages()).toHaveLength(1);
    });

    it('实例 clearTopic 委托给静态方法', () => {
      TemporaryChatBackend.createTopic('temp-1');
      const backend = new TemporaryChatBackend({ topicId: 'temp-1' });
      backend.appendMessage({
        role: 'user',
        content: 'hello',
        status: 'complete',
      });
      backend.clearTopic();
      expect(backend.hasTopic()).toBe(false);
    });
  });

  describe('persistAssistant - 持久化适配接口', () => {
    it('success 状态追加 complete 消息', () => {
      TemporaryChatBackend.createTopic('temp-1');
      const backend = new TemporaryChatBackend({
        topicId: 'temp-1',
        modelId: 'test-model',
      });
      const input: PersistAssistantInput = {
        finalMessage: { content: 'assistant reply', parts: [{ type: 'text', text: 'assistant reply' }] },
        status: 'success',
      };
      backend.persistAssistant(input);
      const messages = backend.getMessages();
      expect(messages).toHaveLength(1);
      expect(messages[0].role).toBe('assistant');
      expect(messages[0].content).toBe('assistant reply');
      expect(messages[0].status).toBe('complete');
      expect(messages[0].modelId).toBe('test-model');
    });

    it('paused 状态追加 aborted 消息', () => {
      TemporaryChatBackend.createTopic('temp-1');
      const backend = new TemporaryChatBackend({ topicId: 'temp-1' });
      backend.persistAssistant({
        finalMessage: { content: 'partial' },
        status: 'paused',
      });
      const messages = backend.getMessages();
      expect(messages[0].status).toBe('aborted');
    });

    it('error 状态追加 error 消息', () => {
      TemporaryChatBackend.createTopic('temp-1');
      const backend = new TemporaryChatBackend({ topicId: 'temp-1' });
      backend.persistAssistant({
        finalMessage: undefined,
        status: 'error',
      });
      const messages = backend.getMessages();
      expect(messages[0].status).toBe('error');
      expect(messages[0].content).toBe('');
    });

    it('persistAssistant 使用 input.modelId 覆盖实例 modelId', () => {
      TemporaryChatBackend.createTopic('temp-1');
      const backend = new TemporaryChatBackend({
        topicId: 'temp-1',
        modelId: 'instance-model',
      });
      backend.persistAssistant({
        finalMessage: { content: 'reply' },
        status: 'success',
        modelId: 'override-model',
      });
      expect(backend.getMessages()[0].modelId).toBe('override-model');
    });
  });

  describe('数据隔离 - 不持久化到磁盘', () => {
    it('__clearAllForTests 清空所有话题', () => {
      TemporaryChatBackend.createTopic('temp-1');
      TemporaryChatBackend.createTopic('temp-2');
      TemporaryChatBackend.__clearAllForTests();
      expect(TemporaryChatBackend.hasTopic('temp-1')).toBe(false);
      expect(TemporaryChatBackend.hasTopic('temp-2')).toBe(false);
    });
  });
});
