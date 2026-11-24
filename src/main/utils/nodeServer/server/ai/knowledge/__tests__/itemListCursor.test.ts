/**
 * @jest-environment node
 */
// info 知识项列表稳定游标分页单测：确定性排序、翻页无重复/漏项
jest.mock('../../../../store/ai/knowledge', () => ({
  AIKnowledgeStore: {
    getItemsByBaseId: jest.fn(),
  },
}));

import { AIKnowledgeStore } from '../../../../store/ai/knowledge';
import itemList from '../itemList';

// info 构造知识项
const makeItem = (id: string, createdAt: number) => ({
  id,
  baseId: 1,
  type: 'file',
  path: `docs/${id}.md`,
  name: id,
  status: 'completed',
  chunkCount: 1,
  createdAt,
  updatedAt: createdAt,
});

// info 调用列表接口
const runList = async (body: { page?: number; pageSize?: number; cursor?: string }) =>
  (await itemList({ requestBody: { body: { baseId: 1, ...body } } } as never)) as {
    list: Array<{ id: string }>;
    total: number;
    nextCursor: string | null;
  };

describe('itemList 稳定游标分页', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // info 相同 createdAt 用于触发 id tie-breaker
    (AIKnowledgeStore.getItemsByBaseId as jest.Mock).mockResolvedValue([
      makeItem('d', 20),
      makeItem('b', 10),
      makeItem('c', 10),
      makeItem('a', 10),
      makeItem('e', 30),
    ]);
  });

  it('按 createdAt + id 确定性排序', async () => {
    const page = await runList({ page: 1, pageSize: 10 });
    expect(page.list.map((item) => item.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('游标翻页无重复无漏项', async () => {
    const first = await runList({ pageSize: 2 });
    expect(first.list.map((item) => item.id)).toEqual(['a', 'b']);
    expect(first.nextCursor).toBeTruthy();

    const second = await runList({ pageSize: 2, cursor: first.nextCursor ?? undefined });
    expect(second.list.map((item) => item.id)).toEqual(['c', 'd']);

    const third = await runList({ pageSize: 2, cursor: second.nextCursor ?? undefined });
    expect(third.list.map((item) => item.id)).toEqual(['e']);
    expect(third.nextCursor).toBeNull();

    const visited = [
      ...first.list.map((item) => item.id),
      ...second.list.map((item) => item.id),
      ...third.list.map((item) => item.id),
    ];
    expect(visited).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
});
