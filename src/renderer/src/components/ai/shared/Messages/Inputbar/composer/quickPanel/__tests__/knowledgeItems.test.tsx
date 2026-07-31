// info 知识库建议项测试 — 验证 setKnowledgeItems 和过滤逻辑
import { getKnowledgeItems, setKnowledgeItems } from '../knowledgeItems';

describe('knowledgeItems', () => {
  beforeEach(() => {
    setKnowledgeItems([]);
  });

  it('返回空列表当没有知识库', () => {
    const items = getKnowledgeItems('');
    expect(items.length).toBe(0);
  });

  it('返回缓存的知识库列表', () => {
    setKnowledgeItems([
      { id: 'kb-1', kind: 'knowledge', label: '知识库A', promptText: '知识库A' },
      { id: 'kb-2', kind: 'knowledge', label: '知识库B', promptText: '知识库B' },
    ]);
    const items = getKnowledgeItems('');
    expect(items.length).toBe(2);
  });

  it('根据查询过滤', () => {
    setKnowledgeItems([
      { id: 'kb-1', kind: 'knowledge', label: '知识库A', promptText: '知识库A' },
      { id: 'kb-2', kind: 'knowledge', label: '知识库B', promptText: '知识库B' },
    ]);
    const items = getKnowledgeItems('A');
    expect(items.length).toBe(1);
    expect(items[0].label).toBe('知识库A');
  });

  it('限制返回数量为 20', () => {
    const items = Array.from({ length: 30 }, (_, i) => ({
      id: `kb-${i}`,
      kind: 'knowledge' as const,
      label: `知识库-${i}`,
      promptText: `知识库-${i}`,
    }));
    setKnowledgeItems(items);
    const result = getKnowledgeItems('');
    expect(result.length).toBe(20);
  });
});