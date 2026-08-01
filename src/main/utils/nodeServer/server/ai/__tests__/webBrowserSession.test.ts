// info Web Browser 会话同步端点处理器单元测试
// info 测试会话 CRUD 操作，含标签页快照管理

import {
  webBrowserSessionSaveHandler,
  webBrowserSessionLoadHandler,
  webBrowserSessionListHandler,
  webBrowserSessionDeleteHandler,
  clearWebBrowserSessions,
} from '../webBrowserSession';

// info 辅助函数：创建请求体
function makeRequest(body: unknown) {
  return { requestBody: { body } };
}

describe('webBrowserSession', () => {
  // info 每个测试前清空存储
  beforeEach(async () => {
    await clearWebBrowserSessions();
  });

  describe('webBrowserSessionSaveHandler', () => {
    // info 创建新会话
    it('应该创建新会话', async () => {
      const result = await webBrowserSessionSaveHandler(
        makeRequest({
          name: '工作会话',
          tabs: [
            { id: 'tab1', url: 'https://github.com', title: 'GitHub', position: 0, pinned: false, muted: false },
          ],
        }),
      );

      expect(result.session).toBeDefined();
      expect(result.session.id).toBeDefined();
      expect(result.session.name).toBe('工作会话');
      expect(result.session.tabs).toHaveLength(1);
      expect(result.session.tabs[0].url).toBe('https://github.com');
      expect(result.session.createdAt).toBeDefined();
      expect(result.session.updatedAt).toBeDefined();
    });

    // info 创建包含多个标签页的会话
    it('应该创建包含多个标签页的会话', async () => {
      const result = await webBrowserSessionSaveHandler(
        makeRequest({
          name: '多标签页',
          tabs: [
            { id: 'tab1', url: 'https://a.com', title: 'A', position: 0, pinned: true, muted: false },
            { id: 'tab2', url: 'https://b.com', title: 'B', position: 1, pinned: false, muted: true },
            { id: 'tab3', url: 'https://c.com', title: 'C', position: 2, pinned: false, muted: false },
          ],
        }),
      );

      expect(result.session.tabs).toHaveLength(3);
      expect(result.session.tabs[0].pinned).toBe(true);
      expect(result.session.tabs[1].muted).toBe(true);
    });

    // info 更新已有会话
    it('应该更新已有会话', async () => {
      const created = await webBrowserSessionSaveHandler(
        makeRequest({
          name: '旧会话',
          tabs: [{ id: 'tab1', url: 'https://old.com', title: 'Old', position: 0, pinned: false, muted: false }],
        }),
      );

      const updated = await webBrowserSessionSaveHandler(
        makeRequest({
          id: created.session.id,
          name: '新会话名',
          tabs: [{ id: 'tab1', url: 'https://new.com', title: 'New', position: 0, pinned: false, muted: false }],
        }),
      );

      expect(updated.session.name).toBe('新会话名');
      expect(updated.session.tabs[0].url).toBe('https://new.com');
      // info 更新后时间应变化
      expect(updated.session.updatedAt).toBeGreaterThanOrEqual(created.session.updatedAt);
    });

    // info 验证空会话名
    it('空会话名应该抛出验证错误', async () => {
      await expect(
        webBrowserSessionSaveHandler(
          makeRequest({
            name: '',
            tabs: [],
          }),
        ),
      ).rejects.toThrow('请求参数校验失败');
    });

    // info 验证不存在的会话更新
    it('更新不存在的会话应该抛出未找到错误', async () => {
      await expect(
        webBrowserSessionSaveHandler(
          makeRequest({
            id: 'nonexistent-id',
            name: '不存在',
            tabs: [],
          }),
        ),
      ).rejects.toThrow('浏览器会话');
    });
  });

  describe('webBrowserSessionLoadHandler', () => {
    // info 加载已有会话
    it('应该加载已有会话', async () => {
      const created = await webBrowserSessionSaveHandler(
        makeRequest({
          name: '加载测试',
          tabs: [{ id: 'tab1', url: 'https://test.com', title: 'Test', position: 0, pinned: false, muted: false }],
        }),
      );

      const result = await webBrowserSessionLoadHandler(
        makeRequest({ id: created.session.id }),
      );

      expect(result.session).toBeDefined();
      expect(result.session.id).toBe(created.session.id);
      expect(result.session.name).toBe('加载测试');
      expect(result.session.tabs).toHaveLength(1);
    });

    // info 加载不存在的会话
    it('加载不存在的会话应该抛出未找到错误', async () => {
      await expect(
        webBrowserSessionLoadHandler(
          makeRequest({ id: 'nonexistent' }),
        ),
      ).rejects.toThrow('浏览器会话');
    });

    // info 验证空 ID
    it('空 ID 应该抛出验证错误', async () => {
      await expect(
        webBrowserSessionLoadHandler(
          makeRequest({ id: '' }),
        ),
      ).rejects.toThrow('请求参数校验失败');
    });
  });

  describe('webBrowserSessionListHandler', () => {
    // info 列表查询
    it('应该查询所有会话', async () => {
      // info 创建两个会话
      await webBrowserSessionSaveHandler(
        makeRequest({
          name: '会话 A',
          tabs: [{ id: 'tab1', url: 'https://a.com', title: 'A', position: 0, pinned: false, muted: false }],
        }),
      );
      await webBrowserSessionSaveHandler(
        makeRequest({
          name: '会话 B',
          tabs: [{ id: 'tab2', url: 'https://b.com', title: 'B', position: 0, pinned: false, muted: false }],
        }),
      );

      const result = await webBrowserSessionListHandler(
        makeRequest({}),
      );

      expect(result.sessions).toHaveLength(2);
      expect(result.total).toBe(2);
    });

    // info 关键词搜索
    it('应该按关键词搜索会话', async () => {
      await webBrowserSessionSaveHandler(
        makeRequest({
          name: '工作会话',
          tabs: [{ id: 'tab1', url: 'https://work.com', title: 'Work', position: 0, pinned: false, muted: false }],
        }),
      );
      await webBrowserSessionSaveHandler(
        makeRequest({
          name: '个人会话',
          tabs: [{ id: 'tab2', url: 'https://personal.com', title: 'Personal', position: 0, pinned: false, muted: false }],
        }),
      );

      const result = await webBrowserSessionListHandler(
        makeRequest({ query: '工作' }),
      );

      expect(result.sessions).toHaveLength(1);
      expect(result.sessions[0].name).toBe('工作会话');
    });

    // info 分页查询
    it('应该支持分页查询', async () => {
      // info 创建三个会话
      for (let i = 0; i < 3; i++) {
        await webBrowserSessionSaveHandler(
          makeRequest({
            name: `会话 ${i}`,
            tabs: [{ id: `tab${i}`, url: `https://${i}.com`, title: `${i}`, position: 0, pinned: false, muted: false }],
          }),
        );
      }

      const result = await webBrowserSessionListHandler(
        makeRequest({ limit: 2, offset: 0 }),
      );

      expect(result.sessions).toHaveLength(2);
      expect(result.total).toBe(3);
      expect(result.limit).toBe(2);
      expect(result.offset).toBe(0);
    });

    // info 空列表
    it('空列表应该返回空数组', async () => {
      const result = await webBrowserSessionListHandler(
        makeRequest({}),
      );

      expect(result.sessions).toHaveLength(0);
      expect(result.total).toBe(0);
    });
  });

  describe('webBrowserSessionDeleteHandler', () => {
    // info 删除已有会话
    it('应该删除已有会话', async () => {
      const created = await webBrowserSessionSaveHandler(
        makeRequest({
          name: '待删除',
          tabs: [{ id: 'tab1', url: 'https://delete.com', title: 'Delete', position: 0, pinned: false, muted: false }],
        }),
      );

      const result = await webBrowserSessionDeleteHandler(
        makeRequest({ id: created.session.id }),
      );

      expect(result.deleted).toBe(true);
      expect(result.id).toBe(created.session.id);

      // info 删除后加载应失败
      await expect(
        webBrowserSessionLoadHandler(makeRequest({ id: created.session.id })),
      ).rejects.toThrow('浏览器会话');
    });

    // info 删除不存在的会话
    it('删除不存在的会话应该抛出未找到错误', async () => {
      await expect(
        webBrowserSessionDeleteHandler(
          makeRequest({ id: 'nonexistent' }),
        ),
      ).rejects.toThrow('浏览器会话');
    });

    // info 验证空 ID
    it('空 ID 应该抛出验证错误', async () => {
      await expect(
        webBrowserSessionDeleteHandler(
          makeRequest({ id: '' }),
        ),
      ).rejects.toThrow('请求参数校验失败');
    });
  });
});