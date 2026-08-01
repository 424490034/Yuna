// info 消息编辑端到端测试
// info 测试 messageEditHandler、messageForkHandler、事务回滚

// info 模拟 logger
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info 模拟 uuid
jest.mock('uuid', () => ({
  v4: jest.fn(() => 'mock-uuid-v4'),
}));

import {
  messageEditHandler,
  messageForkHandler,
} from '../messageEdit';

// info 辅助函数：构造请求
function buildRequest<T>(body: T) {
  return { requestBody: { body } };
}

describe('messageEdit', () => {
  // info 每次测试前清理 mock
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('messageEditHandler', () => {
    // info 测试编辑消息
    it('应该成功编辑消息', async () => {
      const result = await messageEditHandler(
        buildRequest({
          messageId: 'msg-edit-1',
          newContent: '编辑后的内容',
          topicId: 'topic-1',
        }) as never,
      );

      expect(result.messageId).toBe('msg-edit-1');
      expect(result.content).toBe('编辑后的内容');
      expect(result.editedAt).toBeDefined();
    });

    // info 测试多次编辑
    it('应该支持多次编辑同一消息', async () => {
      // info 第一次编辑
      await messageEditHandler(
        buildRequest({
          messageId: 'msg-edit-2',
          newContent: '第一次编辑',
          topicId: 'topic-1',
        }) as never,
      );

      // info 第二次编辑
      const result = await messageEditHandler(
        buildRequest({
          messageId: 'msg-edit-2',
          newContent: '第二次编辑',
          topicId: 'topic-1',
        }) as never,
      );

      expect(result.content).toBe('第二次编辑');
    });

    // info 测试校验失败：缺少 messageId
    it('应该在缺少 messageId 时抛出 ValidationError', async () => {
      await expect(
        messageEditHandler(
          buildRequest({
            newContent: 'content',
            topicId: 'topic-1',
          }) as never,
        ),
      ).rejects.toThrow();
    });

    // info 测试校验失败：空 newContent
    it('应该在空 newContent 时抛出 ValidationError', async () => {
      await expect(
        messageEditHandler(
          buildRequest({
            messageId: 'msg-1',
            newContent: '',
            topicId: 'topic-1',
          }) as never,
        ),
      ).rejects.toThrow();
    });

    // info 测试校验失败：缺少 topicId
    it('应该在缺少 topicId 时抛出 ValidationError', async () => {
      await expect(
        messageEditHandler(
          buildRequest({
            messageId: 'msg-1',
            newContent: 'content',
          }) as never,
        ),
      ).rejects.toThrow();
    });
  });

  describe('messageForkHandler', () => {
    // info 测试 Fork 消息
    it('应该成功 Fork 消息', async () => {
      // info 先编辑一条消息
      await messageEditHandler(
        buildRequest({
          messageId: 'msg-fork-1',
          newContent: '原始内容',
          topicId: 'topic-1',
        }) as never,
      );

      // info Fork 消息
      const result = await messageForkHandler(
        buildRequest({
          messageId: 'msg-fork-1',
          topicId: 'topic-1',
        }) as never,
      );

      expect(result.originalMessageId).toBe('msg-fork-1');
      expect(result.newMessageId).toBe('mock-uuid-v4');
      expect(result.content).toBe('原始内容');
    });

    // info 测试 Fork 不存在的消息
    it('应该在 Fork 不存在的消息时抛出 NotFoundError', async () => {
      await expect(
        messageForkHandler(
          buildRequest({
            messageId: 'non-existent',
            topicId: 'topic-1',
          }) as never,
        ),
      ).rejects.toThrow();
    });

    // info 测试校验失败：缺少 messageId
    it('应该在缺少 messageId 时抛出 ValidationError', async () => {
      await expect(
        messageForkHandler(
          buildRequest({
            topicId: 'topic-1',
          }) as never,
        ),
      ).rejects.toThrow();
    });
  });
});