// info Web Browser Cookie 权限同步端点处理器单元测试
// info 测试 Cookie 权限保存、查询、删除操作

import {
  webBrowserCookieSaveHandler,
  webBrowserCookieListHandler,
  webBrowserCookieDeleteHandler,
  clearWebBrowserCookies,
} from '../webBrowserCookie';

// info 辅助函数：创建请求体
function makeRequest(body: unknown) {
  return { requestBody: { body } };
}

describe('webBrowserCookie', () => {
  // info 每个测试前清空存储
  beforeEach(async () => {
    await clearWebBrowserCookies();
  });

  describe('webBrowserCookieSaveHandler', () => {
    // info 创建新 Cookie 权限
    it('应该创建新 Cookie 权限', async () => {
      const result = await webBrowserCookieSaveHandler(
        makeRequest({
          domain: 'example.com',
          permission: 'allow',
        }),
      );

      expect(result.entry).toBeDefined();
      expect(result.entry.id).toBeDefined();
      expect(result.entry.domain).toBe('example.com');
      expect(result.entry.permission).toBe('allow');
      expect(result.entry.createdAt).toBeDefined();
      expect(result.entry.updatedAt).toBeDefined();
    });

    // info 创建 block 权限
    it('应该创建 block 权限', async () => {
      const result = await webBrowserCookieSaveHandler(
        makeRequest({
          domain: 'tracker.com',
          permission: 'block',
        }),
      );

      expect(result.entry.permission).toBe('block');
    });

    // info 创建 session_only 权限
    it('应该创建 session_only 权限', async () => {
      const result = await webBrowserCookieSaveHandler(
        makeRequest({
          domain: 'session-site.com',
          permission: 'session_only',
        }),
      );

      expect(result.entry.permission).toBe('session_only');
    });

    // info 更新已有权限
    it('应该更新已有权限', async () => {
      const created = await webBrowserCookieSaveHandler(
        makeRequest({
          domain: 'example.com',
          permission: 'allow',
        }),
      );

      const updated = await webBrowserCookieSaveHandler(
        makeRequest({
          id: created.entry.id,
          domain: 'example.com',
          permission: 'block',
        }),
      );

      expect(updated.entry.permission).toBe('block');
      // info 更新后时间应变化
      expect(updated.entry.updatedAt).toBeGreaterThanOrEqual(created.entry.updatedAt);
    });

    // info 相同域名应更新而非新建
    it('相同域名应该更新已有权限而非新建', async () => {
      const first = await webBrowserCookieSaveHandler(
        makeRequest({
          domain: 'duplicate.com',
          permission: 'allow',
        }),
      );

      const second = await webBrowserCookieSaveHandler(
        makeRequest({
          domain: 'duplicate.com',
          permission: 'block',
        }),
      );

      // info 应返回相同 ID
      expect(second.entry.id).toBe(first.entry.id);
      expect(second.entry.permission).toBe('block');

      // info 列表应只有一条记录
      const listResult = await webBrowserCookieListHandler(makeRequest({}));
      expect(listResult.total).toBe(1);
    });

    // info 验证空域名
    it('空域名应该抛出验证错误', async () => {
      await expect(
        webBrowserCookieSaveHandler(
          makeRequest({
            domain: '',
            permission: 'allow',
          }),
        ),
      ).rejects.toThrow('请求参数校验失败');
    });

    // info 验证无效权限
    it('无效权限应该抛出验证错误', async () => {
      await expect(
        webBrowserCookieSaveHandler(
          makeRequest({
            domain: 'example.com',
            permission: 'invalid',
          }),
        ),
      ).rejects.toThrow();
    });

    // info 更新不存在的权限
    it('更新不存在的权限应该抛出未找到错误', async () => {
      await expect(
        webBrowserCookieSaveHandler(
          makeRequest({
            id: 'nonexistent',
            domain: 'example.com',
            permission: 'allow',
          }),
        ),
      ).rejects.toThrow('Cookie 权限');
    });
  });

  describe('webBrowserCookieListHandler', () => {
    // info 查询所有权限
    it('应该查询所有权限', async () => {
      // info 创建两条权限
      await webBrowserCookieSaveHandler(
        makeRequest({ domain: 'a.com', permission: 'allow' }),
      );
      await webBrowserCookieSaveHandler(
        makeRequest({ domain: 'b.com', permission: 'block' }),
      );

      const result = await webBrowserCookieListHandler(
        makeRequest({}),
      );

      expect(result.entries).toHaveLength(2);
      expect(result.total).toBe(2);
    });

    // info 按权限类型过滤
    it('应该按权限类型过滤', async () => {
      await webBrowserCookieSaveHandler(
        makeRequest({ domain: 'allow.com', permission: 'allow' }),
      );
      await webBrowserCookieSaveHandler(
        makeRequest({ domain: 'block.com', permission: 'block' }),
      );
      await webBrowserCookieSaveHandler(
        makeRequest({ domain: 'session.com', permission: 'session_only' }),
      );

      const result = await webBrowserCookieListHandler(
        makeRequest({ permission: 'block' }),
      );

      expect(result.entries).toHaveLength(1);
      expect(result.entries[0].permission).toBe('block');
    });

    // info 按关键词搜索
    it('应该按关键词搜索域名', async () => {
      await webBrowserCookieSaveHandler(
        makeRequest({ domain: 'google.com', permission: 'allow' }),
      );
      await webBrowserCookieSaveHandler(
        makeRequest({ domain: 'github.com', permission: 'allow' }),
      );

      const result = await webBrowserCookieListHandler(
        makeRequest({ query: 'google' }),
      );

      expect(result.entries).toHaveLength(1);
      expect(result.entries[0].domain).toBe('google.com');
    });

    // info 分页查询
    it('应该支持分页查询', async () => {
      // info 创建三条权限
      for (let i = 0; i < 3; i++) {
        await webBrowserCookieSaveHandler(
          makeRequest({ domain: `site${i}.com`, permission: 'allow' }),
        );
      }

      const result = await webBrowserCookieListHandler(
        makeRequest({ limit: 2, offset: 0 }),
      );

      expect(result.entries).toHaveLength(2);
      expect(result.total).toBe(3);
      expect(result.limit).toBe(2);
      expect(result.offset).toBe(0);
    });

    // info 空列表
    it('空列表应该返回空数组', async () => {
      const result = await webBrowserCookieListHandler(
        makeRequest({}),
      );

      expect(result.entries).toHaveLength(0);
      expect(result.total).toBe(0);
    });
  });

  describe('webBrowserCookieDeleteHandler', () => {
    // info 删除已有权限
    it('应该删除已有权限', async () => {
      const created = await webBrowserCookieSaveHandler(
        makeRequest({ domain: 'delete.com', permission: 'allow' }),
      );

      const result = await webBrowserCookieDeleteHandler(
        makeRequest({ id: created.entry.id }),
      );

      expect(result.deleted).toBe(true);
      expect(result.id).toBe(created.entry.id);

      // info 删除后列表应无此记录
      const listResult = await webBrowserCookieListHandler(makeRequest({}));
      expect(listResult.total).toBe(0);
    });

    // info 删除不存在的权限
    it('删除不存在的权限应该抛出未找到错误', async () => {
      await expect(
        webBrowserCookieDeleteHandler(
          makeRequest({ id: 'nonexistent' }),
        ),
      ).rejects.toThrow('Cookie 权限');
    });

    // info 验证空 ID
    it('空 ID 应该抛出验证错误', async () => {
      await expect(
        webBrowserCookieDeleteHandler(
          makeRequest({ id: '' }),
        ),
      ).rejects.toThrow('请求参数校验失败');
    });
  });
});