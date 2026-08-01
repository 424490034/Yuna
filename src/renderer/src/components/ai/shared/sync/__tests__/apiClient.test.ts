// info SyncApiClient 统一客户端测试
// info 测试所有 API 方法的调用和错误处理

import { SyncApiClient, SyncApiError } from '../apiClient';
import { ApiResponse } from '../types';

// info 创建模拟请求函数
function createMockRequestFn() {
  return jest.fn<Promise<ApiResponse<unknown>>, [string, unknown?]>();
}

describe('SyncApiClient', () => {
  // info 每次测试前创建新实例
  let mockRequestFn: jest.Mock;
  let client: SyncApiClient;

  beforeEach(() => {
    mockRequestFn = createMockRequestFn();
    client = new SyncApiClient(mockRequestFn as unknown as <T>(url: string, body?: unknown) => Promise<ApiResponse<T>>);
  });

  describe('saveDraft', () => {
    // info 测试保存草稿成功
    it('应该成功保存草稿', async () => {
      mockRequestFn.mockResolvedValue({
        success: true,
        data: { saved: true, topicId: 'topic-1' },
      });

      const result = await client.saveDraft({
        topicId: 'topic-1',
        draft: { text: 'hello' },
      });

      expect(result.saved).toBe(true);
      expect(result.topicId).toBe('topic-1');
      expect(mockRequestFn).toHaveBeenCalledWith(
        '/ai/draft/save',
        { topicId: 'topic-1', draft: { text: 'hello' } },
      );
    });

    // info 测试保存草稿失败
    it('保存失败时应该抛出 SyncApiError', async () => {
      mockRequestFn.mockResolvedValue({
        success: false,
        error: { code: 'STORAGE_ERROR', message: '存储失败' },
      });

      await expect(
        client.saveDraft({ topicId: 'topic-1', draft: { text: 'hello' } }),
      ).rejects.toThrow(SyncApiError);
    });
  });

  describe('loadDraft', () => {
    // info 测试加载草稿
    it('应该成功加载草稿', async () => {
      mockRequestFn.mockResolvedValue({
        success: true,
        data: {
          topicId: 'topic-1',
          draft: { text: 'hello', tokens: [], updatedAt: 1000 },
        },
      });

      const result = await client.loadDraft('topic-1');
      expect(result.draft).toBeDefined();
      expect(result.draft!.text).toBe('hello');
    });

    // info 测试草稿不存在
    it('草稿不存在时 draft 为 null', async () => {
      mockRequestFn.mockResolvedValue({
        success: true,
        data: { topicId: 'topic-1', draft: null },
      });

      const result = await client.loadDraft('topic-1');
      expect(result.draft).toBeNull();
    });
  });

  describe('removeDraft', () => {
    // info 测试删除草稿
    it('应该成功删除草稿', async () => {
      mockRequestFn.mockResolvedValue({
        success: true,
        data: { removed: true, topicId: 'topic-1' },
      });

      const result = await client.removeDraft('topic-1');
      expect(result.removed).toBe(true);
    });
  });

  describe('quickPhrases', () => {
    // info 测试列表查询
    it('应该返回短语列表', async () => {
      mockRequestFn.mockResolvedValue({
        success: true,
        data: {
          phrases: [
            { id: 'p1', label: '问候', text: '你好', createdAt: 1000, updatedAt: 1000 },
          ],
          total: 1,
        },
      });

      const result = await client.listQuickPhrases();
      expect(result.phrases).toHaveLength(1);
      expect(result.total).toBe(1);
    });

    // info 测试创建短语
    it('应该成功创建短语', async () => {
      mockRequestFn.mockResolvedValue({
        success: true,
        data: {
          phrase: { id: 'p1', label: '问候', text: '你好', createdAt: 1000, updatedAt: 1000 },
        },
      });

      const result = await client.createQuickPhrase({ label: '问候', text: '你好' });
      expect(result.phrase.label).toBe('问候');
    });

    // info 测试更新短语
    it('应该成功更新短语', async () => {
      mockRequestFn.mockResolvedValue({
        success: true,
        data: {
          phrase: { id: 'p1', label: '新问候', text: '你好啊', createdAt: 1000, updatedAt: 2000 },
        },
      });

      const result = await client.updateQuickPhrase({ id: 'p1', label: '新问候' });
      expect(result.phrase.label).toBe('新问候');
    });

    // info 测试删除短语
    it('应该成功删除短语', async () => {
      mockRequestFn.mockResolvedValue({
        success: true,
        data: { deleted: true, id: 'p1' },
      });

      const result = await client.deleteQuickPhrase('p1');
      expect(result.deleted).toBe(true);
    });
  });

  describe('messageEdit', () => {
    // info 测试编辑消息
    it('应该成功编辑消息', async () => {
      mockRequestFn.mockResolvedValue({
        success: true,
        data: { messageId: 'msg-1', content: '新内容', editedAt: 2000 },
      });

      const result = await client.editMessage({
        messageId: 'msg-1',
        newContent: '新内容',
        topicId: 'topic-1',
      });
      expect(result.content).toBe('新内容');
    });

    // info 测试 Fork 消息
    it('应该成功 Fork 消息', async () => {
      mockRequestFn.mockResolvedValue({
        success: true,
        data: { originalMessageId: 'msg-1', newMessageId: 'msg-2', content: '内容' },
      });

      const result = await client.forkMessage({
        messageId: 'msg-1',
        topicId: 'topic-1',
      });
      expect(result.newMessageId).toBe('msg-2');
    });
  });

  describe('inputHistory', () => {
    // info 测试查询输入历史
    it('应该返回输入历史', async () => {
      mockRequestFn.mockResolvedValue({
        success: true,
        data: {
          topicId: 'topic-1',
          messages: [{ id: 'm1', text: '你好', createdAt: 1000 }],
          total: 1,
        },
      });

      const result = await client.queryInputHistory({ topicId: 'topic-1', limit: 50 });
      expect(result.messages).toHaveLength(1);
    });
  });

  describe('toolbarConfig', () => {
    // info 测试保存工具栏配置
    it('应该成功保存工具栏配置', async () => {
      mockRequestFn.mockResolvedValue({
        success: true,
        data: { saved: true, topicId: 'topic-1' },
      });

      const result = await client.saveToolbarConfig({
        topicId: 'topic-1',
        pinnedIds: ['tool-1', 'tool-2'],
      });
      expect(result.saved).toBe(true);
    });

    // info 测试加载工具栏配置
    it('应该成功加载工具栏配置', async () => {
      mockRequestFn.mockResolvedValue({
        success: true,
        data: { topicId: 'topic-1', pinnedIds: ['tool-1'], updatedAt: 1000 },
      });

      const result = await client.loadToolbarConfig('topic-1');
      expect(result.pinnedIds).toEqual(['tool-1']);
    });
  });

  describe('错误处理', () => {
    // info 测试网络错误
    it('网络错误时应该抛出 SyncApiError', async () => {
      mockRequestFn.mockRejectedValue(new Error('Network error'));

      await expect(client.loadDraft('topic-1')).rejects.toThrow(SyncApiError);
    });

    // info 测试 API 返回错误
    it('API 返回错误时应该抛出 SyncApiError', async () => {
      mockRequestFn.mockResolvedValue({
        success: false,
        error: { code: 'NOT_FOUND', message: '资源不存在' },
      });

      try {
        await client.loadDraft('topic-1');
      } catch (error) {
        expect(error).toBeInstanceOf(SyncApiError);
        expect((error as SyncApiError).code).toBe('NOT_FOUND');
      }
    });
  });
});