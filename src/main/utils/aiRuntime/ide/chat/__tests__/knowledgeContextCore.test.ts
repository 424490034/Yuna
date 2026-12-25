// info 知识库上下文段构建测试（system 提示注入内容）

jest.mock('../../../../nodeServer/store/ai/knowledge', () => ({
  AIKnowledgeStore: {
    getKnowledgeDetail: jest.fn(),
    getItemById: jest.fn(),
  },
}));

import {
  buildKnowledgeBaseSection,
  buildKnowledgeDocumentSection,
} from '../knowledgeContextCore';
import { AIKnowledgeStore } from '../../../../nodeServer/store/ai/knowledge';

describe('buildKnowledgeBaseSection', () => {
  beforeEach(() => jest.clearAllMocks());

  it('未选知识库时零注入', async () => {
    expect(await buildKnowledgeBaseSection(undefined)).toBe('');
    expect(await buildKnowledgeBaseSection([])).toBe('');
  });

  it('注入库名与 ID，并给出 knowledge_search 操作指引', async () => {
    (AIKnowledgeStore.getKnowledgeDetail as jest.Mock).mockResolvedValue({
      id: 38,
      name: '支付网关发布手册',
      description: '上线流程',
    });
    const text = await buildKnowledgeBaseSection([38]);
    expect(text).toContain('【已选知识库】');
    expect(text).toContain('支付网关发布手册');
    expect(text).toContain('ID: 38');
    expect(text).toContain('上线流程');
    expect(text).toContain('knowledge_search');
  });

  it('单个库查询失败不影响整体，全部失败时零注入', async () => {
    const mock = AIKnowledgeStore.getKnowledgeDetail as jest.Mock;
    mock.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce({ id: 9, name: '可用的库' });
    const text = await buildKnowledgeBaseSection([1, 9]);
    expect(text).toContain('可用的库');
    expect(text).not.toContain('ID: 1');

    mock.mockReset();
    mock.mockRejectedValue(new Error('boom'));
    expect(await buildKnowledgeBaseSection([1])).toBe('');
  });
});

describe('buildKnowledgeDocumentSection', () => {
  beforeEach(() => jest.clearAllMocks());

  it('未选文档时零注入', async () => {
    expect(await buildKnowledgeDocumentSection(undefined)).toBe('');
    expect(await buildKnowledgeDocumentSection([])).toBe('');
  });

  it('注入文档名、itemId、所属库 ID 与会话句柄，并给出 knowledge_read 指引', async () => {
    (AIKnowledgeStore.getItemById as jest.Mock).mockResolvedValue({
      id: 'item-abc',
      baseId: 38,
      name: '发布前置检查清单',
    });
    const text = await buildKnowledgeDocumentSection(['item-abc'], 'thread-1');
    expect(text).toContain('【已选知识库文档】');
    expect(text).toContain('发布前置检查清单');
    expect(text).toContain('itemId: item-abc');
    expect(text).toContain('所属知识库 ID: 38');
    expect(text).toMatch(/handle: k1\./);
    expect(text).toContain('knowledge_read');
  });

  it('查不到的文档被跳过，全部查不到时零注入', async () => {
    (AIKnowledgeStore.getItemById as jest.Mock).mockResolvedValue(undefined);
    expect(await buildKnowledgeDocumentSection(['missing'])).toBe('');
  });
});
