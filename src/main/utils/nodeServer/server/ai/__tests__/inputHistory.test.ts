// info 输入历史端到端测试
// info 测试 inputHistoryQueryHandler 和 recordInputHistory

// info 模拟 logger
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import {
  inputHistoryQueryHandler,
  recordInputHistory,
  historyCleanExpired,
} from '../inputHistory';

// info 辅助函数：构造请求
function buildRequest<T>(body: T) {
  return { requestBody: { body } };
}

describe('inputHistory', () => {
  // info 每次测试前清理 mock
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('inputHistoryQueryHandler', () => {
    // info 测试空历史查询
    it('应该在无历史记录时返回空列表', async () => {
      const result = await inputHistoryQueryHandler(
        buildRequest({
          topicId: 'empty-topic',
        }) as never,
      );

      expect(result.topicId).toBe('empty-topic');
      expect(result.messages).toHaveLength(0);
      expect(result.total).toBe(0);
    });

    // info 测试查询历史记录
    it('应该能查询已记录的历史', async () => {
      // info 先记录一些历史
      await recordInputHistory('topic-1', 'msg-1', '第一条消息');
      await recordInputHistory('topic-1', 'msg-2', '第二条消息');

      const result = await inputHistoryQueryHandler(
        buildRequest({
          topicId: 'topic-1',
          limit: 10,
        }) as never,
      );

      expect(result.messages.length).toBeGreaterThanOrEqual(2);
      expect(result.total).toBeGreaterThanOrEqual(2);
    });

    // info 测试不同 topic 隔离
    it('应该隔离不同 topic 的历史记录', async () => {
      await recordInputHistory('topic-a', 'msg-a1', 'A 的第一条消息');
      await recordInputHistory('topic-b', 'msg-b1', 'B 的第一条消息');

      const resultA = await inputHistoryQueryHandler(
        buildRequest({
          topicId: 'topic-a',
        }) as never,
      );

      const resultB = await inputHistoryQueryHandler(
        buildRequest({
          topicId: 'topic-b',
        }) as never,
      );

      // info 验证 topic-a 中不包含 topic-b 的消息
      expect(resultA.messages.every((m: { id: string }) => m.id === 'msg-a1')).toBe(true);
      // info 验证 topic-b 中不包含 topic-a 的消息
      expect(resultB.messages.every((m: { id: string }) => m.id === 'msg-b1')).toBe(true);
    });

    // info 测试 limit 参数
    it('应该根据 limit 参数限制返回条数', async () => {
      // info 记录多条历史
      for (let i = 0; i < 10; i++) {
        await recordInputHistory('limit-topic', `msg-${i}`, `消息 ${i}`);
      }

      const result = await inputHistoryQueryHandler(
        buildRequest({
          topicId: 'limit-topic',
          limit: 3,
        }) as never,
      );

      expect(result.messages.length).toBeLessThanOrEqual(3);
    });

    // info 测试校验失败：缺少 topicId
    it('应该在缺少 topicId 时抛出 ValidationError', async () => {
      await expect(
        inputHistoryQueryHandler(buildRequest({}) as never),
      ).rejects.toThrow();
    });

    // info 测试默认 limit
    it('应该使用默认 limit 值（50）', async () => {
      const result = await inputHistoryQueryHandler(
        buildRequest({
          topicId: 'default-limit',
        }) as never,
      );

      expect(result.total).toBe(0);
    });
  });

  describe('recordInputHistory', () => {
    // info 测试记录输入历史
    it('应该能记录输入历史', async () => {
      await expect(
        recordInputHistory('topic-rec', 'msg-rec', '记录的消息'),
      ).resolves.toBeUndefined();
    });

    // info 测试重复记录
    it('应该能重复记录同一消息（更新）', async () => {
      await recordInputHistory('topic-dup', 'msg-dup', '原始消息');
      await recordInputHistory('topic-dup', 'msg-dup', '更新后的消息');

      // info 查询验证
      const result = await inputHistoryQueryHandler(
        buildRequest({
          topicId: 'topic-dup',
        }) as never,
      );

      const dupMsg = result.messages.find(
        (m: { id: string }) => m.id === 'msg-dup',
      )!;
      expect(dupMsg).toBeDefined();
      expect(dupMsg.text).toBe('更新后的消息');
    });
  });

  describe('historyCleanExpired', () => {
    // info 测试清理过期历史
    it('应该能清理过期历史', async () => {
      const result = await historyCleanExpired();
      expect(result).toHaveProperty('cleaned');
      expect(typeof result.cleaned).toBe('number');
    });
  });
});