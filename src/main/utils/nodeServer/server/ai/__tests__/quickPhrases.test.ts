// info 快捷短语端到端测试
// info 测试 quickPhraseListHandler、quickPhraseCreateHandler、
// info quickPhraseUpdateHandler、quickPhraseDeleteHandler

// info 模拟 logger
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info 模拟 uuid（每次返回唯一 ID，计数器永不重置确保跨测试唯一）
let uuidCounter = 0;
jest.mock('uuid', () => ({
  v4: jest.fn(() => {
    uuidCounter += 1;
    return `mock-phrase-id-${uuidCounter}`;
  }),
}));

import {
  quickPhraseListHandler,
  quickPhraseCreateHandler,
  quickPhraseUpdateHandler,
  quickPhraseDeleteHandler,
} from '../quickPhrases';

// info 辅助函数：构造请求
function buildRequest<T>(body: T) {
  return { requestBody: { body } };
}

describe('quickPhrases', () => {
  // info 每次测试前仅清理 mock 调用记录，不重置 uuid 计数器
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('quickPhraseCreateHandler', () => {
    // info 测试创建快捷短语
    it('应该成功创建快捷短语', async () => {
      const result = await quickPhraseCreateHandler(
        buildRequest({
          label: `问候语-test-${Date.now()}`,
          text: '你好，有什么可以帮助你的？',
        }) as never,
      );

      expect(result.phrase).toBeDefined();
      expect(result.phrase.label).toContain('问候语-test');
      expect(result.phrase.text).toBe('你好，有什么可以帮助你的？');
    });

    // info 测试创建重复标签
    it('应该在同名标签时抛出 ConflictError', async () => {
      const label = `唯一标签-${Date.now()}`;
      await quickPhraseCreateHandler(
        buildRequest({
          label,
          text: '内容',
        }) as never,
      );

      await expect(
        quickPhraseCreateHandler(
          buildRequest({
            label,
            text: '另一个内容',
          }) as never,
        ),
      ).rejects.toThrow();
    });

    // info 测试校验失败：空 label
    it('应该在空 label 时抛出 ValidationError', async () => {
      await expect(
        quickPhraseCreateHandler(
          buildRequest({
            label: '',
            text: 'content',
          }) as never,
        ),
      ).rejects.toThrow();
    });

    // info 测试校验失败：空 text
    it('应该在空 text 时抛出 ValidationError', async () => {
      await expect(
        quickPhraseCreateHandler(
          buildRequest({
            label: `校验标签-${Date.now()}`,
            text: '',
          }) as never,
        ),
      ).rejects.toThrow();
    });
  });

  describe('quickPhraseListHandler', () => {
    // info 测试查询列表返回格式正确
    it('应该能返回短语列表', async () => {
      const result = await quickPhraseListHandler(
        buildRequest({}) as never,
      );

      expect(result).toHaveProperty('phrases');
      expect(result).toHaveProperty('total');
      expect(Array.isArray(result.phrases)).toBe(true);
      expect(typeof result.total).toBe('number');
    });

    // info 测试查询刚创建的短语
    it('应该能查询刚创建的短语', async () => {
      const label = `查询测试-${Date.now()}`;
      const created = await quickPhraseCreateHandler(
        buildRequest({
          label,
          text: '内容',
        }) as never,
      );

      const result = await quickPhraseListHandler(
        buildRequest({}) as never,
      );

      const found = result.phrases.find(
        (p: { id: string }) => p.id === created.phrase.id,
      )!;
      expect(found).toBeDefined();
      expect(found.label).toBe(label);
    });

    // info 测试搜索过滤
    it('应该能根据搜索关键词过滤', async () => {
      const label = `产品介绍-${Date.now()}`;
      await quickPhraseCreateHandler(
        buildRequest({
          label,
          text: '我们的产品是最好的',
        }) as never,
      );
      await quickPhraseCreateHandler(
        buildRequest({
          label: `技术支持-${Date.now()}`,
          text: '请提供您的系统信息',
        }) as never,
      );

      const result = await quickPhraseListHandler(
        buildRequest({
          search: '产品介绍',
        }) as never,
      );

      expect(result.phrases.length).toBeGreaterThanOrEqual(1);
      const hasMatch = result.phrases.some(
        (p: { label: string }) => p.label.includes('产品介绍'),
      );
      expect(hasMatch).toBe(true);
    });
  });

  describe('quickPhraseUpdateHandler', () => {
    // info 测试更新短语
    it('应该能更新快捷短语', async () => {
      const created = await quickPhraseCreateHandler(
        buildRequest({
          label: `旧标签-${Date.now()}`,
          text: '旧内容',
        }) as never,
      );

      const result = await quickPhraseUpdateHandler(
        buildRequest({
          id: created.phrase.id,
          label: `新标签-${Date.now()}`,
          text: '新内容',
        }) as never,
      );

      expect(result.phrase.label).toContain('新标签');
      expect(result.phrase.text).toBe('新内容');
    });

    // info 测试更新不存在的短语
    it('应该在不存在的短语时抛出 NotFoundError', async () => {
      await expect(
        quickPhraseUpdateHandler(
          buildRequest({
            id: `non-existent-${Date.now()}`,
            label: '新标签',
          }) as never,
        ),
      ).rejects.toThrow();
    });

    // info 测试更新时标签冲突
    it('应该在新标签与其他短语冲突时抛出 ConflictError', async () => {
      const conflictLabel = `独占标签-${Date.now()}`;
      await quickPhraseCreateHandler(
        buildRequest({
          label: conflictLabel,
          text: '内容',
        }) as never,
      );

      const created = await quickPhraseCreateHandler(
        buildRequest({
          label: `另一个标签-${Date.now()}`,
          text: '另一个内容',
        }) as never,
      );

      await expect(
        quickPhraseUpdateHandler(
          buildRequest({
            id: created.phrase.id,
            label: conflictLabel,
          }) as never,
        ),
      ).rejects.toThrow();
    });
  });

  describe('quickPhraseDeleteHandler', () => {
    // info 测试删除短语
    it('应该能删除快捷短语', async () => {
      const created = await quickPhraseCreateHandler(
        buildRequest({
          label: `待删除-${Date.now()}`,
          text: '将被删除的内容',
        }) as never,
      );

      const result = await quickPhraseDeleteHandler(
        buildRequest({
          id: created.phrase.id,
        }) as never,
      );

      expect(result.deleted).toBe(true);
      expect(result.id).toBe(created.phrase.id);
    });

    // info 测试删除不存在的短语
    it('应该在不存在的短语时抛出 NotFoundError', async () => {
      await expect(
        quickPhraseDeleteHandler(
          buildRequest({
            id: `non-existent-${Date.now()}`,
          }) as never,
        ),
      ).rejects.toThrow();
    });

    // info 测试校验失败：缺少 id
    it('应该在缺少 id 时抛出 ValidationError', async () => {
      await expect(
        quickPhraseDeleteHandler(buildRequest({}) as never),
      ).rejects.toThrow();
    });
  });

  describe('端到端流程', () => {
    // info 测试完整的 CRUD 流程
    it('应该完成完整的 CRUD 流程', async () => {
      const label = `CRUD测试-${Date.now()}`;
      // info 创建
      const created = await quickPhraseCreateHandler(
        buildRequest({
          label,
          text: 'CRUD内容',
        }) as never,
      );
      expect(created.phrase.label).toBe(label);

      // info 查询
      const list = await quickPhraseListHandler(
        buildRequest({}) as never,
      );
      const found = list.phrases.find(
        (p: { id: string }) => p.id === created.phrase.id,
      );
      expect(found).toBeDefined();

      // info 更新
      const updated = await quickPhraseUpdateHandler(
        buildRequest({
          id: created.phrase.id,
          text: '更新后的CRUD内容',
        }) as never,
      );
      expect(updated.phrase.text).toBe('更新后的CRUD内容');

      // info 删除
      const deleted = await quickPhraseDeleteHandler(
        buildRequest({
          id: created.phrase.id,
        }) as never,
      );
      expect(deleted.deleted).toBe(true);

      // info 验证已删除
      await expect(
        quickPhraseDeleteHandler(
          buildRequest({
            id: created.phrase.id,
          }) as never,
        ),
      ).rejects.toThrow();
    });
  });
});