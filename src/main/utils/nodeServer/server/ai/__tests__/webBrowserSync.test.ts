// info Web Browser 标签页同步后端单元测试
// info 覆盖 save/load/list/delete 四个处理器，含校验、错误处理、边界条件

import {
  webBrowserTabSaveHandler,
  webBrowserTabLoadHandler,
  webBrowserTabListHandler,
  webBrowserTabDeleteHandler,
  clearWebBrowserTabs,
} from '../webBrowserSync';

// info 辅助函数：创建请求体
function makeRequest(body: unknown) {
  return { requestBody: { body } };
}

describe('webBrowserSync', () => {
  // info 每个测试前清空存储
  beforeEach(async () => {
    await clearWebBrowserTabs();
  });
  describe('webBrowserTabSaveHandler', () => {
    // info 创建新标签页
    it('应该创建新标签页', async () => {
      const result = await webBrowserTabSaveHandler(
        makeRequest({
          url: 'https://example.com',
          title: 'Example',
          position: 0,
        }),
      );

      expect(result.tab).toBeDefined();
      expect(result.tab.id).toBeDefined();
      expect(result.tab.url).toBe('https://example.com');
      expect(result.tab.title).toBe('Example');
      expect(result.tab.position).toBe(0);
      expect(result.tab.pinned).toBe(false);
      expect(result.tab.muted).toBe(false);
      expect(result.tab.createdAt).toBeDefined();
      expect(result.tab.updatedAt).toBeDefined();
    });

    // info 创建带可选字段的标签页
    it('应该创建带 favicon、pinned、muted 的标签页', async () => {
      const result = await webBrowserTabSaveHandler(
        makeRequest({
          url: 'https://example.com',
          title: 'Example',
          favicon: 'https://example.com/favicon.ico',
          pinned: true,
          muted: true,
        }),
      );

      expect(result.tab.favicon).toBe('https://example.com/favicon.ico');
      expect(result.tab.pinned).toBe(true);
      expect(result.tab.muted).toBe(true);
    });

    // info 更新已有标签页
    it('应该更新已有标签页', async () => {
      const created = await webBrowserTabSaveHandler(
        makeRequest({
          url: 'https://example.com',
          title: 'Example',
          position: 0,
        }),
      );

      const updated = await webBrowserTabSaveHandler(
        makeRequest({
          id: created.tab.id,
          url: 'https://example.com/updated',
          title: 'Updated',
          position: 1,
          pinned: true,
        }),
      );

      expect(updated.tab.id).toBe(created.tab.id);
      expect(updated.tab.url).toBe('https://example.com/updated');
      expect(updated.tab.title).toBe('Updated');
      expect(updated.tab.position).toBe(1);
      expect(updated.tab.pinned).toBe(true);
    });

    // info 更新不存在的标签页应抛出 NotFoundError
    it('应该对不存在的标签页 ID 抛出 NotFoundError', async () => {
      await expect(
        webBrowserTabSaveHandler(
          makeRequest({
            id: 'non-existent-id',
            url: 'https://example.com',
            title: 'Example',
          }),
        ),
      ).rejects.toThrow('标签页 不存在');
    });

    // info 校验空 URL
    it('应该拒绝空 URL', async () => {
      await expect(
        webBrowserTabSaveHandler(
          makeRequest({
            url: '',
            title: 'Example',
          }),
        ),
      ).rejects.toThrow('请求参数校验失败');
    });
  });

  describe('webBrowserTabLoadHandler', () => {
    // info 加载存在的标签页
    it('应该加载存在的标签页', async () => {
      const saved = await webBrowserTabSaveHandler(
        makeRequest({
          url: 'https://example.com',
          title: 'Example',
        }),
      );

      const result = await webBrowserTabLoadHandler(
        makeRequest({ id: saved.tab.id }),
      );

      expect(result.tab.id).toBe(saved.tab.id);
      expect(result.tab.url).toBe('https://example.com');
    });

    // info 加载不存在的标签页
    it('应该对不存在的标签页抛出 NotFoundError', async () => {
      await expect(
        webBrowserTabLoadHandler(makeRequest({ id: 'non-existent' })),
      ).rejects.toThrow('标签页 不存在');
    });
  });

  describe('webBrowserTabListHandler', () => {
    // info 查询空列表
    it('应该返回空列表', async () => {
      const result = await webBrowserTabListHandler(makeRequest({}));

      expect(result.tabs).toEqual([]);
      expect(result.total).toBe(0);
    });

    // info 查询所有标签页
    it('应该返回所有标签页（按 position 排序）', async () => {
      await webBrowserTabSaveHandler(
        makeRequest({ url: 'https://b.com', title: 'B', position: 2 }),
      );
      await webBrowserTabSaveHandler(
        makeRequest({ url: 'https://a.com', title: 'A', position: 0 }),
      );
      await webBrowserTabSaveHandler(
        makeRequest({ url: 'https://c.com', title: 'C', position: 1 }),
      );

      const result = await webBrowserTabListHandler(makeRequest({}));

      expect(result.tabs.length).toBe(3);
      expect(result.total).toBe(3);
      expect(result.tabs[0].position).toBe(0);
      expect(result.tabs[1].position).toBe(1);
      expect(result.tabs[2].position).toBe(2);
    });

    // info 查询固定标签页
    it('应该只返回固定标签页', async () => {
      await webBrowserTabSaveHandler(
        makeRequest({ url: 'https://a.com', title: 'A', pinned: true }),
      );
      await webBrowserTabSaveHandler(
        makeRequest({ url: 'https://b.com', title: 'B', pinned: false }),
      );

      const result = await webBrowserTabListHandler(
        makeRequest({ pinnedOnly: true }),
      );

      expect(result.tabs.length).toBe(1);
      expect(result.tabs[0].url).toBe('https://a.com');
    });
  });

  describe('webBrowserTabDeleteHandler', () => {
    // info 删除存在的标签页
    it('应该删除标签页', async () => {
      const saved = await webBrowserTabSaveHandler(
        makeRequest({ url: 'https://example.com', title: 'Example' }),
      );

      const result = await webBrowserTabDeleteHandler(
        makeRequest({ id: saved.tab.id }),
      );

      expect(result.deleted).toBe(true);
      expect(result.id).toBe(saved.tab.id);

      // info 删除后加载应抛出异常
      await expect(
        webBrowserTabLoadHandler(makeRequest({ id: saved.tab.id })),
      ).rejects.toThrow('标签页 不存在');
    });

    // info 删除不存在的标签页
    it('应该对不存在的标签页抛出 NotFoundError', async () => {
      await expect(
        webBrowserTabDeleteHandler(makeRequest({ id: 'non-existent' })),
      ).rejects.toThrow('标签页 不存在');
    });
  });
});