// info 删除知识库必须先关闭索引连接再删除索引文件，避免 Windows 句柄占用导致 EPERM

const mockOrder: string[] = [];

jest.mock('../../../../store/ai/knowledge', () => ({
  AIKnowledgeStore: {
    deleteKnowledge: jest.fn(async () => {
      mockOrder.push('deleteKnowledge');
    }),
  },
}));
jest.mock('../../../../../ai/tools/repository/KnowledgeIndexStoreCache', () => ({
  knowledgeIndexStoreCache: {
    invalidate: jest.fn(async () => {
      mockOrder.push('invalidate');
    }),
  },
}));
jest.mock('../../../../../ai/tools/repository/KnowledgeIndexStore', () => ({
  KnowledgeIndexStore: {
    deleteIndex: jest.fn(() => {
      mockOrder.push('deleteIndex');
    }),
  },
}));

import delKnowledge from '../del';
import { knowledgeIndexStoreCache } from '../../../../../ai/tools/repository/KnowledgeIndexStoreCache';

describe('AIKnowledge del handler', () => {
  it('先关闭索引缓存连接，再删除索引文件', async () => {
    mockOrder.length = 0;

    await delKnowledge({ requestBody: { body: { id: 7 } } } as never);

    expect(mockOrder).toEqual(['deleteKnowledge', 'invalidate', 'deleteIndex']);
    expect(knowledgeIndexStoreCache.invalidate).toHaveBeenCalledWith('7');
  });
});
