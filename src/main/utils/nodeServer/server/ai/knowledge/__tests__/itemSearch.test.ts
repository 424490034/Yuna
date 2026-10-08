// info 知识项关键词分页搜索 handler 测试
// info 覆盖入参归一化（默认分页）与向 store 的转发契约

jest.mock('../../../../store/ai/knowledge', () => ({
  AIKnowledgeStore: {
    searchItemsByBaseId: jest.fn(),
  },
}));

import itemSearch from '../itemSearch';
import { AIKnowledgeStore } from '../../../../store/ai/knowledge';

// info 辅助函数：构造 nodeServer handler 入参
function buildRequest<T>(body: T) {
  return { requestBody: { body } };
}

describe('AIKnowledge itemSearch handler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('把 baseId 与关键词、分页参数透传给 store', async () => {
    const search = AIKnowledgeStore.searchItemsByBaseId as jest.Mock;
    search.mockResolvedValue({ list: [], total: 0, page: 2, pageSize: 5 });

    const result = await itemSearch(
      buildRequest({ baseId: 7, keyword: '手册', page: 2, pageSize: 5 }) as never,
    );

    expect(search).toHaveBeenCalledWith(7, '手册', 2, 5);
    expect(result).toEqual({ list: [], total: 0, page: 2, pageSize: 5 });
  });

  it('未传分页参数时回落默认 page=1 / pageSize=20', async () => {
    const search = AIKnowledgeStore.searchItemsByBaseId as jest.Mock;
    search.mockResolvedValue({ list: [], total: 0, page: 1, pageSize: 20 });

    await itemSearch(buildRequest({ baseId: 3 }) as never);

    expect(search).toHaveBeenCalledWith(3, undefined, 1, 20);
  });
});
