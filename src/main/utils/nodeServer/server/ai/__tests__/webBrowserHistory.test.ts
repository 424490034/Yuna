// info Web Browser 浏览历史同步端点处理器单元测试
// info 测试历史记录的保存、查询、搜索和删除

import {
  webBrowserHistorySaveHandler,
  webBrowserHistoryQueryHandler,
  webBrowserHistoryDeleteHandler,
  clearWebBrowserHistory,
} from '../webBrowserHistory';

// info 辅助函数：创建请求体
function makeRequest(body: unknown) {
  return { requestBody: { body } };
}

describe('webBrowserHistory', () => {
  // info 每个测试前清空存储
  beforeEach(async () => {
    await clearWebBrowserHistory();
  });

  describe('webBrowserHistorySaveHandler', () => {
    // info 记录浏览历史
    it('应该记录浏览历史', async () => {
      const result = await webBrowserHistorySaveHandler(
        makeRequest({
          url: 'https://example.com',
          title: 'Example',
        }),
      );

      expect(result.entry).toBeDefined();
      expect(result.entry.id).toBeDefined();
      expect(result.entry.url).toBe('https://example.com');
      expect(result.entry.title).toBe('Example');
      expect(result.entry.visitCount).toBe(1);
    });

    // info 重复访问增加计数
    it('应该在重复访问时增加访问计数', async () => {
      await webBrowserHistorySaveHandler(
        makeRequest({ url: 'https://example.com', title: 'Example' }),
      );

      const result = await webBrowserHistorySaveHandler(
        makeRequest({ url: 'https://example.com', title: 'Updated' }),
      );

      expect(result.entry!.visitCount).toBe(2);
      expect(result.entry!.title).toBe('Updated');
    });

    // info 记录带 favicon 的历史
    it('应该记录带 favicon 的历史', async () => {
      const result = await webBrowserHistorySaveHandler(
        makeRequest({
          url: 'https://example.com',
          title: 'Example',
          favicon: 'https://example.com/favicon.ico',
        }),
      );

      expect(result.entry.favicon).toBe('https://example.com/favicon.ico');
    });
  });

  describe('webBrowserHistoryQueryHandler', () => {
    // info 查询历史记录列表
    it('应该查询历史记录列表', async () => {
      await webBrowserHistorySaveHandler(
        makeRequest({ url: 'https://a.com', title: 'A' }),
      );
      await webBrowserHistorySaveHandler(
        makeRequest({ url: 'https://b.com', title: 'B' }),
      );

      const result = await webBrowserHistoryQueryHandler(makeRequest({}));

      expect(result.entries).toHaveLength(2);
      expect(result.total).toBe(2);
    });

    // info 支持关键词搜索
    it('应该支持关键词搜索', async () => {
      await webBrowserHistorySaveHandler(
        makeRequest({ url: 'https://google.com', title: 'Google Search' }),
      );
      await webBrowserHistorySaveHandler(
        makeRequest({ url: 'https://github.com', title: 'GitHub' }),
      );

      const result = await webBrowserHistoryQueryHandler(
        makeRequest({ query: 'google' }),
      );

      expect(result.entries).toHaveLength(1);
      expect(result.entries[0].title).toBe('Google Search');
    });

    // info 支持分页
    it('应该支持分页', async () => {
      for (let i = 0; i < 5; i++) {
        await webBrowserHistorySaveHandler(
          makeRequest({ url: `https://${i}.com`, title: `Site ${i}` }),
        );
      }

      const result = await webBrowserHistoryQueryHandler(
        makeRequest({ limit: 2, offset: 1 }),
      );

      expect(result.entries).toHaveLength(2);
      expect(result.limit).toBe(2);
      expect(result.offset).toBe(1);
      expect(result.total).toBe(5);
    });

    // info 按访问时间降序排列
    it('应该按访问时间降序排列', async () => {
      await webBrowserHistorySaveHandler(
        makeRequest({ url: 'https://old.com', title: 'Old' }),
      );
      // info 等待确保时间戳不同
      await new Promise((r) => setTimeout(r, 10));
      await webBrowserHistorySaveHandler(
        makeRequest({ url: 'https://new.com', title: 'New' }),
      );

      const result = await webBrowserHistoryQueryHandler(makeRequest({}));

      expect(result.entries[0].title).toBe('New');
    });
  });

  describe('webBrowserHistoryDeleteHandler', () => {
    // info 删除单条历史
    it('应该删除单条历史', async () => {
      const created = await webBrowserHistorySaveHandler(
        makeRequest({ url: 'https://example.com', title: 'Example' }),
      );

      const result = await webBrowserHistoryDeleteHandler(
        makeRequest({ id: created.entry.id }),
      );

      expect(result.deleted).toBe(true);
    });

    // info 清空所有历史
    it('应该清空所有历史', async () => {
      await webBrowserHistorySaveHandler(
        makeRequest({ url: 'https://a.com', title: 'A' }),
      );
      await webBrowserHistorySaveHandler(
        makeRequest({ url: 'https://b.com', title: 'B' }),
      );

      const result = await webBrowserHistoryDeleteHandler(
        makeRequest({ clearAll: true }),
      );

      expect(result.deleted).toBe(true);
      expect(result.count).toBe(2);

      const queryResult = await webBrowserHistoryQueryHandler(makeRequest({}));
      expect(queryResult.entries).toHaveLength(0);
    });
  });
});