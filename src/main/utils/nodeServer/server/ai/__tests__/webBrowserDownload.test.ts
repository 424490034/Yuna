// info Web Browser 下载历史同步端点处理器单元测试
// info 测试下载历史记录、查询、删除操作

import {
  webBrowserDownloadSaveHandler,
  webBrowserDownloadQueryHandler,
  webBrowserDownloadDeleteHandler,
  clearWebBrowserDownloads,
} from '../webBrowserDownload';

// info 辅助函数：创建请求体
function makeRequest(body: unknown) {
  return { requestBody: { body } };
}

describe('webBrowserDownload', () => {
  // info 每个测试前清空存储
  beforeEach(async () => {
    await clearWebBrowserDownloads();
  });

  describe('webBrowserDownloadSaveHandler', () => {
    // info 记录下载
    it('应该记录下载', async () => {
      const result = await webBrowserDownloadSaveHandler(
        makeRequest({
          url: 'https://example.com/file.zip',
          filename: 'file.zip',
          fileSize: 1024000,
          mimeType: 'application/zip',
          savePath: '/downloads/file.zip',
          status: 'completed',
          progress: 100,
        }),
      );

      expect(result.entry).toBeDefined();
      expect(result.entry.id).toBeDefined();
      expect(result.entry.url).toBe('https://example.com/file.zip');
      expect(result.entry.filename).toBe('file.zip');
      expect(result.entry.fileSize).toBe(1024000);
      expect(result.entry.mimeType).toBe('application/zip');
      expect(result.entry.status).toBe('completed');
      expect(result.entry.progress).toBe(100);
      expect(result.entry.startedAt).toBeDefined();
      expect(result.entry.completedAt).toBeDefined();
    });

    // info 记录下载中的条目
    it('应该记录进行中的下载', async () => {
      const result = await webBrowserDownloadSaveHandler(
        makeRequest({
          url: 'https://example.com/large.zip',
          filename: 'large.zip',
          status: 'in_progress',
          progress: 50,
        }),
      );

      expect(result.entry.status).toBe('in_progress');
      expect(result.entry.progress).toBe(50);
      expect(result.entry.completedAt).toBeUndefined();
    });

    // info 记录失败的下载
    it('应该记录失败的下载', async () => {
      const result = await webBrowserDownloadSaveHandler(
        makeRequest({
          url: 'https://example.com/fail.zip',
          filename: 'fail.zip',
          status: 'failed',
          progress: 30,
        }),
      );

      expect(result.entry.status).toBe('failed');
      expect(result.entry.progress).toBe(30);
    });

    // info 记录含来源URL的下载
    it('应该记录包含来源页面 URL 的下载', async () => {
      const result = await webBrowserDownloadSaveHandler(
        makeRequest({
          url: 'https://cdn.com/video.mp4',
          filename: 'video.mp4',
          sourceUrl: 'https://example.com/page',
        }),
      );

      expect(result.entry.sourceUrl).toBe('https://example.com/page');
    });

    // info 验证空 URL
    it('空 URL 应该抛出验证错误', async () => {
      await expect(
        webBrowserDownloadSaveHandler(
          makeRequest({
            url: '',
            filename: 'test.zip',
          }),
        ),
      ).rejects.toThrow('请求参数校验失败');
    });

    // info 验证空文件名
    it('空文件名应该抛出验证错误', async () => {
      await expect(
        webBrowserDownloadSaveHandler(
          makeRequest({
            url: 'https://example.com/file.zip',
            filename: '',
          }),
        ),
      ).rejects.toThrow('请求参数校验失败');
    });
  });

  describe('webBrowserDownloadQueryHandler', () => {
    // info 查询所有下载记录
    it('应该查询所有下载记录', async () => {
      // info 创建两条记录
      await webBrowserDownloadSaveHandler(
        makeRequest({
          url: 'https://a.com/a.zip',
          filename: 'a.zip',
          status: 'completed',
        }),
      );
      await webBrowserDownloadSaveHandler(
        makeRequest({
          url: 'https://b.com/b.zip',
          filename: 'b.zip',
          status: 'completed',
        }),
      );

      const result = await webBrowserDownloadQueryHandler(
        makeRequest({}),
      );

      expect(result.entries).toHaveLength(2);
      expect(result.total).toBe(2);
    });

    // info 按状态过滤
    it('应该按状态过滤下载记录', async () => {
      await webBrowserDownloadSaveHandler(
        makeRequest({
          url: 'https://a.com/a.zip',
          filename: 'a.zip',
          status: 'completed',
        }),
      );
      await webBrowserDownloadSaveHandler(
        makeRequest({
          url: 'https://b.com/b.zip',
          filename: 'b.zip',
          status: 'failed',
        }),
      );

      const result = await webBrowserDownloadQueryHandler(
        makeRequest({ status: 'failed' }),
      );

      expect(result.entries).toHaveLength(1);
      expect(result.entries[0].status).toBe('failed');
    });

    // info 按关键词搜索
    it('应该按关键词搜索下载记录', async () => {
      await webBrowserDownloadSaveHandler(
        makeRequest({
          url: 'https://work.com/report.pdf',
          filename: 'report.pdf',
        }),
      );
      await webBrowserDownloadSaveHandler(
        makeRequest({
          url: 'https://personal.com/photo.jpg',
          filename: 'photo.jpg',
        }),
      );

      const result = await webBrowserDownloadQueryHandler(
        makeRequest({ query: 'report' }),
      );

      expect(result.entries).toHaveLength(1);
      expect(result.entries[0].filename).toBe('report.pdf');
    });

    // info 分页查询
    it('应该支持分页查询', async () => {
      // info 创建三条记录
      for (let i = 0; i < 3; i++) {
        await webBrowserDownloadSaveHandler(
          makeRequest({
            url: `https://example.com/${i}.zip`,
            filename: `${i}.zip`,
          }),
        );
      }

      const result = await webBrowserDownloadQueryHandler(
        makeRequest({ limit: 2, offset: 0 }),
      );

      expect(result.entries).toHaveLength(2);
      expect(result.total).toBe(3);
      expect(result.limit).toBe(2);
      expect(result.offset).toBe(0);
    });

    // info 空列表
    it('空列表应该返回空数组', async () => {
      const result = await webBrowserDownloadQueryHandler(
        makeRequest({}),
      );

      expect(result.entries).toHaveLength(0);
      expect(result.total).toBe(0);
    });
  });

  describe('webBrowserDownloadDeleteHandler', () => {
    // info 删除单条下载记录
    it('应该删除单条下载记录', async () => {
      const created = await webBrowserDownloadSaveHandler(
        makeRequest({
          url: 'https://example.com/delete.zip',
          filename: 'delete.zip',
        }),
      );

      const result = await webBrowserDownloadDeleteHandler(
        makeRequest({ id: created.entry.id }),
      );

      expect(result.deleted).toBe(true);
      expect(result.id).toBe(created.entry.id);

      // info 删除后查询应无此记录
      const queryResult = await webBrowserDownloadQueryHandler(makeRequest({}));
      expect(queryResult.total).toBe(0);
    });

    // info 清空所有下载历史
    it('应该清空所有下载历史', async () => {
      // info 创建三条记录
      for (let i = 0; i < 3; i++) {
        await webBrowserDownloadSaveHandler(
          makeRequest({
            url: `https://example.com/${i}.zip`,
            filename: `${i}.zip`,
          }),
        );
      }

      const result = await webBrowserDownloadDeleteHandler(
        makeRequest({ clearAll: true }),
      );

      expect(result.deleted).toBe(true);
      expect(result.count).toBe(3);

      // info 清空后查询应无记录
      const queryResult = await webBrowserDownloadQueryHandler(makeRequest({}));
      expect(queryResult.total).toBe(0);
    });

    // info 删除不存在的记录
    it('删除不存在的记录应该抛出未找到错误', async () => {
      await expect(
        webBrowserDownloadDeleteHandler(
          makeRequest({ id: 'nonexistent' }),
        ),
      ).rejects.toThrow('下载记录');
    });

    // info 无 id 或 clearAll 应抛出验证错误
    it('无 id 或 clearAll 应该抛出验证错误', async () => {
      await expect(
        webBrowserDownloadDeleteHandler(
          makeRequest({}),
        ),
      ).rejects.toThrow('请求参数校验失败');
    });
  });
});