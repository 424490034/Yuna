// info 草稿缓存端到端测试
// info 测试 draftSaveHandler、draftLoadHandler、draftRemoveHandler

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
  draftSaveHandler,
  draftLoadHandler,
  draftRemoveHandler,
  draftCleanExpired,
} from '../draftCache';

// info 辅助函数：构造请求
function buildRequest<T>(body: T) {
  return { requestBody: { body } };
}

describe('draftCache', () => {
  // info 每次测试前清理 mock
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('draftSaveHandler', () => {
    // info 测试保存草稿
    it('应该成功保存草稿', async () => {
      const result = await draftSaveHandler(
        buildRequest({
          topicId: 'topic-1',
          draft: { text: 'hello world' },
        }) as never,
      );

      expect(result.saved).toBe(true);
      expect(result.topicId).toBe('topic-1');
    });

    // info 测试保存带 token 的草稿
    it('应该成功保存带 token 的草稿', async () => {
      const result = await draftSaveHandler(
        buildRequest({
          topicId: 'topic-2',
          draft: {
            text: 'hello',
            tokens: [
              { type: 'text', content: 'hello', position: 0 },
            ],
          },
        }) as never,
      );

      expect(result.saved).toBe(true);
    });

    // info 测试校验失败：缺少 topicId
    it('应该在缺少 topicId 时抛出 ValidationError', async () => {
      await expect(
        draftSaveHandler(
          buildRequest({
            draft: { text: 'hello' },
          }) as never,
        ),
      ).rejects.toThrow();
    });

    // info 测试校验失败：空 topicId
    it('应该在空 topicId 时抛出 ValidationError', async () => {
      await expect(
        draftSaveHandler(
          buildRequest({
            topicId: '',
            draft: { text: 'hello' },
          }) as never,
        ),
      ).rejects.toThrow();
    });

    // info 测试更新已存在的草稿
    it('应该能更新已存在的草稿', async () => {
      // info 先保存
      await draftSaveHandler(
        buildRequest({
          topicId: 'topic-3',
          draft: { text: 'first version' },
        }) as never,
      );

      // info 再更新
      const result = await draftSaveHandler(
        buildRequest({
          topicId: 'topic-3',
          draft: { text: 'updated version' },
        }) as never,
      );

      expect(result.saved).toBe(true);

      // info 验证更新
      const loaded = await draftLoadHandler(
        buildRequest({ topicId: 'topic-3' }) as never,
      );
      expect(loaded.draft?.text).toBe('updated version');
    });
  });

  describe('draftLoadHandler', () => {
    // info 测试加载不存在的草稿
    it('应该在草稿不存在时返回 null', async () => {
      const result = await draftLoadHandler(
        buildRequest({ topicId: 'non-existent' }) as never,
      );

      expect(result.topicId).toBe('non-existent');
      expect(result.draft).toBeNull();
    });

    // info 测试加载已保存的草稿
    it('应该能加载已保存的草稿', async () => {
      // info 先保存
      await draftSaveHandler(
        buildRequest({
          topicId: 'topic-load',
          draft: { text: 'load test' },
        }) as never,
      );

      // info 再加载
      const result = await draftLoadHandler(
        buildRequest({ topicId: 'topic-load' }) as never,
      );

      expect(result.draft).not.toBeNull();
      expect(result.draft!.text).toBe('load test');
      expect(result.draft!.updatedAt).toBeDefined();
    });

    // info 测试校验失败：缺少 topicId
    it('应该在缺少 topicId 时抛出 ValidationError', async () => {
      await expect(
        draftLoadHandler(buildRequest({}) as never),
      ).rejects.toThrow();
    });
  });

  describe('draftRemoveHandler', () => {
    // info 测试删除存在的草稿
    it('应该成功删除草稿', async () => {
      // info 先保存
      await draftSaveHandler(
        buildRequest({
          topicId: 'topic-remove',
          draft: { text: 'to be removed' },
        }) as never,
      );

      // info 删除
      const result = await draftRemoveHandler(
        buildRequest({ topicId: 'topic-remove' }) as never,
      );

      expect(result.removed).toBe(true);
      expect(result.topicId).toBe('topic-remove');

      // info 验证已删除
      const loaded = await draftLoadHandler(
        buildRequest({ topicId: 'topic-remove' }) as never,
      );
      expect(loaded.draft).toBeNull();
    });

    // info 测试删除不存在的草稿
    it('应该在不存在的草稿时返回 removed: false', async () => {
      const result = await draftRemoveHandler(
        buildRequest({ topicId: 'non-existent' }) as never,
      );

      expect(result.removed).toBe(false);
    });

    // info 测试校验失败：缺少 topicId
    it('应该在缺少 topicId 时抛出 ValidationError', async () => {
      await expect(
        draftRemoveHandler(buildRequest({}) as never),
      ).rejects.toThrow();
    });
  });

  describe('draftCleanExpired', () => {
    // info 测试清理过期草稿
    it('应该能清理过期草稿', async () => {
      const result = await draftCleanExpired();
      expect(result).toHaveProperty('cleaned');
      expect(typeof result.cleaned).toBe('number');
    });
  });

  describe('端到端流程', () => {
    // info 测试完整的保存→加载→删除流程
    it('应该完成完整的保存→加载→删除流程', async () => {
      const topicId = 'e2e-topic';

      // info 保存
      const saveResult = await draftSaveHandler(
        buildRequest({
          topicId,
          draft: { text: 'e2e test content' },
        }) as never,
      );
      expect(saveResult.saved).toBe(true);

      // info 加载
      const loadResult = await draftLoadHandler(
        buildRequest({ topicId }) as never,
      );
      expect(loadResult.draft!.text).toBe('e2e test content');

      // info 更新
      await draftSaveHandler(
        buildRequest({
          topicId,
          draft: { text: 'e2e updated content' },
        }) as never,
      );

      // info 再次加载验证更新
      const reloadResult = await draftLoadHandler(
        buildRequest({ topicId }) as never,
      );
      expect(reloadResult.draft!.text).toBe('e2e updated content');

      // info 删除
      const removeResult = await draftRemoveHandler(
        buildRequest({ topicId }) as never,
      );
      expect(removeResult.removed).toBe(true);

      // info 验证删除后加载为 null
      const afterRemove = await draftLoadHandler(
        buildRequest({ topicId }) as never,
      );
      expect(afterRemove.draft).toBeNull();
    });
  });
});