// info Web Search 搜索历史同步端点处理器单元测试
// info 测试搜索历史的记录、查询、删除操作

import {
  webSearchHistorySaveHandler,
  webSearchHistoryQueryHandler,
  webSearchHistoryDeleteHandler,
  clearWebSearchHistory,
} from '../webSearchHistory';

// info 辅助函数：创建请求体
function makeRequest(body: unknown) {
  return { requestBody: { body } };
}

describe('webSearchHistory', () => {
  // info 每个测试前清空存储
  beforeEach(async () => {
    await clearWebSearchHistory();
  });

  describe('webSearchHistorySaveHandler', () => {
    // info 记录搜索
    it('应该记录搜索', async () => {
      const result = await webSearchHistorySaveHandler(
        makeRequest({
          query: 'TypeScript 教程',
          providerId: 'google',
          resultCount: 15,
          status: 'completed',
          durationMs: 350,
        }),
      );

      expect(result.entry).toBeDefined();
      expect(result.entry.id).toBeDefined();
      expect(result.entry.query).toBe('TypeScript 教程');
      expect(result.entry.providerId).toBe('google');
      expect(result.entry.resultCount).toBe(15);
      expect(result.entry.status).toBe('completed');
      expect(result.entry.durationMs).toBe(350);
      expect(result.entry.searchedAt).toBeDefined();
    });

    // info 记录失败的搜索
    it('应该记录失败的搜索', async () => {
      const result = await webSearchHistorySaveHandler(
        makeRequest({
          query: '无结果查询',
          status: 'failed',
          resultCount: 0,
        }),
      );

      expect(result.entry.status).toBe('failed');
    });

    // info 记录超时的搜索
    it('应该记录超时的搜索', async () => {
      const result = await webSearchHistorySaveHandler(
        makeRequest({
          query: '慢查询',
          status: 'timeout',
          durationMs: 10000,
        }),
      );

      expect(result.entry.status).toBe('timeout');
      expect(result.entry.durationMs).toBe(10000);
    });

    // info 记录关联话题的搜索
    it('应该记录关联话题 ID 的搜索', async () => {
      const result = await webSearchHistorySaveHandler(
        makeRequest({
          query: 'React Hooks',
          topicId: 'topic-123',
        }),
      );

      expect(result.entry.topicId).toBe('topic-123');
    });

    // info 验证空关键词
    it('空关键词应该抛出验证错误', async () => {
      await expect(
        webSearchHistorySaveHandler(
          makeRequest({
            query: '',
          }),
        ),
      ).rejects.toThrow('请求参数校验失败');
    });
  });

  describe('webSearchHistoryQueryHandler', () => {
    // info 查询所有搜索历史
    it('应该查询所有搜索历史', async () => {
      // info 创建两条记录
      await webSearchHistorySaveHandler(
        makeRequest({ query: 'React', resultCount: 10 }),
      );
      await webSearchHistorySaveHandler(
        makeRequest({ query: 'Vue', resultCount: 8 }),
      );

      const result = await webSearchHistoryQueryHandler(
        makeRequest({}),
      );

      expect(result.entries).toHaveLength(2);
      expect(result.total).toBe(2);
    });

    // info 按关键词搜索
    it('应该按关键词搜索', async () => {
      await webSearchHistorySaveHandler(
        makeRequest({ query: 'React 教程' }),
      );
      await webSearchHistorySaveHandler(
        makeRequest({ query: 'Vue 教程' }),
      );

      const result = await webSearchHistoryQueryHandler(
        makeRequest({ query: 'React' }),
      );

      expect(result.entries).toHaveLength(1);
      expect(result.entries[0].query).toBe('React 教程');
    });

    // info 按话题 ID 过滤
    it('应该按话题 ID 过滤', async () => {
      await webSearchHistorySaveHandler(
        makeRequest({ query: '搜索A', topicId: 'topic-1' }),
      );
      await webSearchHistorySaveHandler(
        makeRequest({ query: '搜索B', topicId: 'topic-2' }),
      );

      const result = await webSearchHistoryQueryHandler(
        makeRequest({ topicId: 'topic-1' }),
      );

      expect(result.entries).toHaveLength(1);
      expect(result.entries[0].topicId).toBe('topic-1');
    });

    // info 分页查询
    it('应该支持分页查询', async () => {
      for (let i = 0; i < 3; i++) {
        await webSearchHistorySaveHandler(
          makeRequest({ query: `搜索 ${i}` }),
        );
      }

      const result = await webSearchHistoryQueryHandler(
        makeRequest({ limit: 2, offset: 0 }),
      );

      expect(result.entries).toHaveLength(2);
      expect(result.total).toBe(3);
      expect(result.limit).toBe(2);
      expect(result.offset).toBe(0);
    });

    // info 空列表
    it('空列表应该返回空数组', async () => {
      const result = await webSearchHistoryQueryHandler(
        makeRequest({}),
      );

      expect(result.entries).toHaveLength(0);
      expect(result.total).toBe(0);
    });
  });

  describe('webSearchHistoryDeleteHandler', () => {
    // info 删除单条记录
    it('应该删除单条记录', async () => {
      const created = await webSearchHistorySaveHandler(
        makeRequest({ query: '待删除' }),
      );

      const result = await webSearchHistoryDeleteHandler(
        makeRequest({ id: created.entry.id }),
      );

      expect(result.deleted).toBe(true);
      expect(result.id).toBe(created.entry.id);

      // info 删除后查询应无此记录
      const queryResult = await webSearchHistoryQueryHandler(makeRequest({}));
      expect(queryResult.total).toBe(0);
    });

    // info 清空所有搜索历史
    it('应该清空所有搜索历史', async () => {
      for (let i = 0; i < 3; i++) {
        await webSearchHistorySaveHandler(
          makeRequest({ query: `搜索 ${i}` }),
        );
      }

      const result = await webSearchHistoryDeleteHandler(
        makeRequest({ clearAll: true }),
      );

      expect(result.deleted).toBe(true);
      expect(result.count).toBe(3);

      const queryResult = await webSearchHistoryQueryHandler(makeRequest({}));
      expect(queryResult.total).toBe(0);
    });

    // info 删除不存在的记录
    it('删除不存在的记录应该抛出未找到错误', async () => {
      await expect(
        webSearchHistoryDeleteHandler(
          makeRequest({ id: 'nonexistent' }),
        ),
      ).rejects.toThrow('搜索历史');
    });

    // info 无 id 或 clearAll 应抛出验证错误
    it('无 id 或 clearAll 应该抛出验证错误', async () => {
      await expect(
        webSearchHistoryDeleteHandler(
          makeRequest({}),
        ),
      ).rejects.toThrow('请求参数校验失败');
    });
  });
});