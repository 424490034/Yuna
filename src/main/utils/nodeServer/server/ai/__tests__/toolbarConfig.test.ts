// info 工具栏配置端到端测试
// info 测试 toolbarConfigSaveHandler、toolbarConfigLoadHandler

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
  toolbarConfigSaveHandler,
  toolbarConfigLoadHandler,
} from '../toolbarConfig';

// info 辅助函数：构造请求
function buildRequest<T>(body: T) {
  return { requestBody: { body } };
}

describe('toolbarConfig', () => {
  // info 每次测试前清理 mock
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('toolbarConfigSaveHandler', () => {
    // info 测试保存工具栏配置
    it('应该成功保存工具栏配置', async () => {
      const result = await toolbarConfigSaveHandler(
        buildRequest({
          topicId: 'topic-tb-1',
          pinnedIds: ['tool-1', 'tool-2'],
        }) as never,
      );

      expect(result.saved).toBe(true);
      expect(result.topicId).toBe('topic-tb-1');
    });

    // info 测试保存空 pinnedIds
    it('应该能保存空 pinnedIds', async () => {
      const result = await toolbarConfigSaveHandler(
        buildRequest({
          topicId: 'topic-tb-2',
          pinnedIds: [],
        }) as never,
      );

      expect(result.saved).toBe(true);
    });

    // info 测试更新已存在的配置
    it('应该能更新已存在的工具栏配置', async () => {
      // info 先保存
      await toolbarConfigSaveHandler(
        buildRequest({
          topicId: 'topic-tb-3',
          pinnedIds: ['tool-1'],
        }) as never,
      );

      // info 再更新
      await toolbarConfigSaveHandler(
        buildRequest({
          topicId: 'topic-tb-3',
          pinnedIds: ['tool-1', 'tool-2', 'tool-3'],
        }) as never,
      );

      // info 验证更新
      const loaded = await toolbarConfigLoadHandler(
        buildRequest({ topicId: 'topic-tb-3' }) as never,
      );
      expect(loaded.pinnedIds).toEqual(['tool-1', 'tool-2', 'tool-3']);
    });

    // info 测试校验失败：缺少 topicId
    it('应该在缺少 topicId 时抛出 ValidationError', async () => {
      await expect(
        toolbarConfigSaveHandler(
          buildRequest({
            pinnedIds: ['tool-1'],
          }) as never,
        ),
      ).rejects.toThrow();
    });
  });

  describe('toolbarConfigLoadHandler', () => {
    // info 测试加载不存在的配置
    it('应该在不存在的配置时返回空 pinnedIds', async () => {
      const result = await toolbarConfigLoadHandler(
        buildRequest({ topicId: 'non-existent-tb' }) as never,
      );

      expect(result.topicId).toBe('non-existent-tb');
      expect(result.pinnedIds).toEqual([]);
    });

    // info 测试加载已保存的配置
    it('应该能加载已保存的工具栏配置', async () => {
      // info 先保存
      await toolbarConfigSaveHandler(
        buildRequest({
          topicId: 'topic-tb-load',
          pinnedIds: ['tool-a', 'tool-b'],
        }) as never,
      );

      // info 再加载
      const result = await toolbarConfigLoadHandler(
        buildRequest({ topicId: 'topic-tb-load' }) as never,
      );

      expect(result.pinnedIds).toEqual(['tool-a', 'tool-b']);
      expect(result.updatedAt).toBeDefined();
    });

    // info 测试校验失败：缺少 topicId
    it('应该在缺少 topicId 时抛出 ValidationError', async () => {
      await expect(
        toolbarConfigLoadHandler(buildRequest({}) as never),
      ).rejects.toThrow();
    });
  });

  describe('端到端流程', () => {
    // info 测试完整的保存→加载→更新流程
    it('应该完成完整的工具栏配置流程', async () => {
      const topicId = 'e2e-toolbar';

      // info 初始加载（空配置）
      const initial = await toolbarConfigLoadHandler(
        buildRequest({ topicId }) as never,
      );
      expect(initial.pinnedIds).toEqual([]);

      // info 保存配置
      await toolbarConfigSaveHandler(
        buildRequest({
          topicId,
          pinnedIds: ['tool-x', 'tool-y'],
        }) as never,
      );

      // info 加载并验证
      const loaded = await toolbarConfigLoadHandler(
        buildRequest({ topicId }) as never,
      );
      expect(loaded.pinnedIds).toEqual(['tool-x', 'tool-y']);

      // info 更新为空
      await toolbarConfigSaveHandler(
        buildRequest({
          topicId,
          pinnedIds: [],
        }) as never,
      );

      const empty = await toolbarConfigLoadHandler(
        buildRequest({ topicId }) as never,
      );
      expect(empty.pinnedIds).toEqual([]);
    });
  });
});