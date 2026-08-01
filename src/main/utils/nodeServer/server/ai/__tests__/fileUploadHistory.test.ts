// info File Upload 文件上传历史同步端点处理器单元测试
// info 测试文件上传历史的记录、查询、删除操作

import {
  fileUploadHistorySaveHandler,
  fileUploadHistoryQueryHandler,
  fileUploadHistoryDeleteHandler,
  clearFileUploadHistory,
} from '../fileUploadHistory';

// info 辅助函数：创建请求体
function makeRequest(body: unknown) {
  return { requestBody: { body } };
}

describe('fileUploadHistory', () => {
  // info 每个测试前清空存储
  beforeEach(async () => {
    await clearFileUploadHistory();
  });

  describe('fileUploadHistorySaveHandler', () => {
    // info 记录上传
    it('应该记录上传', async () => {
      const result = await fileUploadHistorySaveHandler(
        makeRequest({
          filename: 'report.pdf',
          fileSize: 2048000,
          mimeType: 'application/pdf',
          filePath: '/uploads/report.pdf',
          status: 'completed',
          progress: 100,
          durationMs: 1200,
        }),
      );

      expect(result.entry).toBeDefined();
      expect(result.entry.id).toBeDefined();
      expect(result.entry.filename).toBe('report.pdf');
      expect(result.entry.fileSize).toBe(2048000);
      expect(result.entry.mimeType).toBe('application/pdf');
      expect(result.entry.status).toBe('completed');
      expect(result.entry.progress).toBe(100);
      expect(result.entry.durationMs).toBe(1200);
      expect(result.entry.startedAt).toBeDefined();
      expect(result.entry.completedAt).toBeDefined();
    });

    // info 记录上传中的文件
    it('应该记录上传中的文件', async () => {
      const result = await fileUploadHistorySaveHandler(
        makeRequest({
          filename: 'large.zip',
          fileSize: 104857600,
          status: 'uploading',
          progress: 45,
        }),
      );

      expect(result.entry.status).toBe('uploading');
      expect(result.entry.progress).toBe(45);
      expect(result.entry.completedAt).toBeUndefined();
    });

    // info 记录失败的上传
    it('应该记录失败的上传', async () => {
      const result = await fileUploadHistorySaveHandler(
        makeRequest({
          filename: 'corrupt.zip',
          status: 'failed',
          errorMessage: '网络连接中断',
          progress: 30,
        }),
      );

      expect(result.entry.status).toBe('failed');
      expect(result.entry.errorMessage).toBe('网络连接中断');
    });

    // info 记录关联话题的上传
    it('应该记录关联话题 ID 的上传', async () => {
      const result = await fileUploadHistorySaveHandler(
        makeRequest({
          filename: 'image.png',
          topicId: 'topic-456',
        }),
      );

      expect(result.entry.topicId).toBe('topic-456');
    });

    // info 验证空文件名
    it('空文件名应该抛出验证错误', async () => {
      await expect(
        fileUploadHistorySaveHandler(
          makeRequest({
            filename: '',
          }),
        ),
      ).rejects.toThrow('请求参数校验失败');
    });
  });

  describe('fileUploadHistoryQueryHandler', () => {
    // info 查询所有上传历史
    it('应该查询所有上传历史', async () => {
      await fileUploadHistorySaveHandler(
        makeRequest({ filename: 'a.pdf', status: 'completed' }),
      );
      await fileUploadHistorySaveHandler(
        makeRequest({ filename: 'b.pdf', status: 'completed' }),
      );

      const result = await fileUploadHistoryQueryHandler(
        makeRequest({}),
      );

      expect(result.entries).toHaveLength(2);
      expect(result.total).toBe(2);
    });

    // info 按状态过滤
    it('应该按状态过滤', async () => {
      await fileUploadHistorySaveHandler(
        makeRequest({ filename: 'ok.pdf', status: 'completed' }),
      );
      await fileUploadHistorySaveHandler(
        makeRequest({ filename: 'fail.pdf', status: 'failed' }),
      );
      await fileUploadHistorySaveHandler(
        makeRequest({ filename: 'pending.pdf', status: 'pending' }),
      );

      const result = await fileUploadHistoryQueryHandler(
        makeRequest({ status: 'failed' }),
      );

      expect(result.entries).toHaveLength(1);
      expect(result.entries[0].status).toBe('failed');
    });

    // info 按关键词搜索
    it('应该按关键词搜索', async () => {
      await fileUploadHistorySaveHandler(
        makeRequest({ filename: 'work-report.pdf' }),
      );
      await fileUploadHistorySaveHandler(
        makeRequest({ filename: 'personal-photo.png' }),
      );

      const result = await fileUploadHistoryQueryHandler(
        makeRequest({ query: 'report' }),
      );

      expect(result.entries).toHaveLength(1);
      expect(result.entries[0].filename).toBe('work-report.pdf');
    });

    // info 按话题 ID 过滤
    it('应该按话题 ID 过滤', async () => {
      await fileUploadHistorySaveHandler(
        makeRequest({ filename: 'a.pdf', topicId: 'topic-1' }),
      );
      await fileUploadHistorySaveHandler(
        makeRequest({ filename: 'b.pdf', topicId: 'topic-2' }),
      );

      const result = await fileUploadHistoryQueryHandler(
        makeRequest({ topicId: 'topic-1' }),
      );

      expect(result.entries).toHaveLength(1);
      expect(result.entries[0].topicId).toBe('topic-1');
    });

    // info 分页查询
    it('应该支持分页查询', async () => {
      for (let i = 0; i < 3; i++) {
        await fileUploadHistorySaveHandler(
          makeRequest({ filename: `file-${i}.pdf` }),
        );
      }

      const result = await fileUploadHistoryQueryHandler(
        makeRequest({ limit: 2, offset: 0 }),
      );

      expect(result.entries).toHaveLength(2);
      expect(result.total).toBe(3);
      expect(result.limit).toBe(2);
      expect(result.offset).toBe(0);
    });

    // info 空列表
    it('空列表应该返回空数组', async () => {
      const result = await fileUploadHistoryQueryHandler(
        makeRequest({}),
      );

      expect(result.entries).toHaveLength(0);
      expect(result.total).toBe(0);
    });
  });

  describe('fileUploadHistoryDeleteHandler', () => {
    // info 删除单条记录
    it('应该删除单条记录', async () => {
      const created = await fileUploadHistorySaveHandler(
        makeRequest({ filename: 'delete.pdf' }),
      );

      const result = await fileUploadHistoryDeleteHandler(
        makeRequest({ id: created.entry.id }),
      );

      expect(result.deleted).toBe(true);
      expect(result.id).toBe(created.entry.id);

      const queryResult = await fileUploadHistoryQueryHandler(makeRequest({}));
      expect(queryResult.total).toBe(0);
    });

    // info 清空所有上传历史
    it('应该清空所有上传历史', async () => {
      for (let i = 0; i < 3; i++) {
        await fileUploadHistorySaveHandler(
          makeRequest({ filename: `file-${i}.pdf` }),
        );
      }

      const result = await fileUploadHistoryDeleteHandler(
        makeRequest({ clearAll: true }),
      );

      expect(result.deleted).toBe(true);
      expect(result.count).toBe(3);

      const queryResult = await fileUploadHistoryQueryHandler(makeRequest({}));
      expect(queryResult.total).toBe(0);
    });

    // info 删除不存在的记录
    it('删除不存在的记录应该抛出未找到错误', async () => {
      await expect(
        fileUploadHistoryDeleteHandler(
          makeRequest({ id: 'nonexistent' }),
        ),
      ).rejects.toThrow('文件上传历史');
    });

    // info 无 id 或 clearAll 应抛出验证错误
    it('无 id 或 clearAll 应该抛出验证错误', async () => {
      await expect(
        fileUploadHistoryDeleteHandler(
          makeRequest({}),
        ),
      ).rejects.toThrow('请求参数校验失败');
    });
  });
});