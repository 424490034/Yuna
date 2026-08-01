// info Prompt 管理同步端点测试
// info 测试 Prompt 的列表、创建、更新、删除操作

// info 模拟 PromptStore（隔离数据库依赖）
const mockStore = {
  list: jest.fn(),
  getById: jest.fn(),
  createPrompt: jest.fn(),
  update: jest.fn(),
  delete: jest.fn(),
};

jest.mock('../../../store/ai/promptStore', () => ({
  PromptStore: mockStore,
}));

import {
  promptListHandler,
  promptDetailHandler,
  promptCreateHandler,
  promptUpdateHandler,
  promptDeleteHandler,
} from '../prompt';

// info 辅助函数：创建请求体
function makeRequest<T>(body: T) {
  return { requestBody: { body } };
}

describe('promptSync', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('promptCreateHandler', () => {
    // info 创建提示
    it('应该创建提示', async () => {
      mockStore.createPrompt.mockResolvedValue({
        id: 'test-id-1',
        title: '测试提示',
        content: '这是测试内容',
      });

      const result = await promptCreateHandler(
        makeRequest({
          title: '测试提示',
          content: '这是测试内容',
        }),
      );

      expect(result.data).toBeDefined();
      const prompt = result.data as Record<string, unknown>;
      expect(prompt.title).toBe('测试提示');
      expect(prompt.content).toBe('这是测试内容');
    });

    // info 空标题应该抛出错误
    it('空标题应该抛出错误', async () => {
      await expect(
        promptCreateHandler(
          makeRequest({ title: '', content: '内容' }),
        ),
      ).rejects.toThrow('标题不能为空');
    });

    // info 空内容应该抛出错误
    it('空内容应该抛出错误', async () => {
      await expect(
        promptCreateHandler(
          makeRequest({ title: '标题', content: '' }),
        ),
      ).rejects.toThrow('内容不能为空');
    });

    // info 超长标题应该抛出错误
    it('超长标题应该抛出错误', async () => {
      await expect(
        promptCreateHandler(
          makeRequest({
            title: 'a'.repeat(300),
            content: '内容',
          }),
        ),
      ).rejects.toThrow('标题不能超过 256 字符');
    });
  });

  describe('promptListHandler', () => {
    // info 列表查询
    it('应该查询提示列表', async () => {
      mockStore.list.mockResolvedValue([
        { id: '1', title: '提示1', content: '内容1' },
      ]);

      const result = await promptListHandler(makeRequest({}));

      expect(result.data).toBeDefined();
      expect(Array.isArray(result.data)).toBe(true);
    });

    // info 按关键词搜索
    it('应该按关键词搜索', async () => {
      mockStore.list.mockResolvedValue([
        { id: '2', title: '搜索测试标题', content: '搜索测试内容' },
      ]);

      const result = await promptListHandler(
        makeRequest({ search: '搜索测试' }),
      );

      const data = result.data as Array<Record<string, unknown>>;
      expect(data.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('promptDetailHandler', () => {
    // info 查询详情
    it('应该查询提示详情', async () => {
      mockStore.getById.mockResolvedValue({
        id: 'test-id-3',
        title: '详情测试',
        content: '详情内容',
      });

      const result = await promptDetailHandler(
        makeRequest({ id: 'test-id-3' }),
      );

      const detail = result.data as Record<string, unknown>;
      expect(detail.title).toBe('详情测试');
      expect(detail.content).toBe('详情内容');
    });
  });

  describe('promptUpdateHandler', () => {
    // info 更新标题
    it('应该更新提示标题', async () => {
      mockStore.update.mockResolvedValue({
        id: 'test-id-4',
        title: '新标题',
        content: '原始内容',
      });

      const result = await promptUpdateHandler(
        makeRequest({
          id: 'test-id-4',
          title: '新标题',
        }),
      );

      const updated = result.data as Record<string, unknown>;
      expect(updated.title).toBe('新标题');
      expect(updated.content).toBe('原始内容');
    });

    // info 更新不存在的提示
    it('更新不存在的提示应该抛出错误', async () => {
      mockStore.update.mockResolvedValue(null);

      await expect(
        promptUpdateHandler(
          makeRequest({ id: 'nonexistent', title: '标题' }),
        ),
      ).rejects.toThrow('Prompt 不存在');
    });
  });

  describe('promptDeleteHandler', () => {
    // info 删除提示
    it('应该删除提示', async () => {
      mockStore.delete.mockResolvedValue(true);

      const result = await promptDeleteHandler(
        makeRequest({ id: 'test-id-5' }),
      );

      const data = result.data as Record<string, unknown>;
      expect(data.ok).toBe(true);
    });

    // info 删除不存在的提示
    it('删除不存在的提示应该抛出错误', async () => {
      mockStore.delete.mockResolvedValue(false);

      await expect(
        promptDeleteHandler(makeRequest({ id: 'nonexistent' })),
      ).rejects.toThrow('Prompt 不存在');
    });
  });
});