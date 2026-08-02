// info 知识库源测试 — 验证 getKnowledgeItems、buildKnowledgeItemsFromOptions 逻辑
import {
  getKnowledgeItems,
  setKnowledgeItems,
  buildKnowledgeItemsFromOptions,
} from '../knowledgeBaseSource';
import type { QuickPanelItem } from '../suggestionItem';

// info 构建测试用 QuickPanelItem
function makeKbItem(id: number, name: string): QuickPanelItem {
  return {
    id: `kb-${id}`,
    kind: 'knowledge',
    label: name,
    promptText: name,
    payload: { knowledgeBaseId: id },
  };
}

describe('setKnowledgeItems', () => {
  it('设置知识库列表后可通过 getKnowledgeItems 获取', () => {
    const items = [makeKbItem(1, '知识库A'), makeKbItem(2, '知识库B')];
    setKnowledgeItems(items);
    const result = getKnowledgeItems('');
    expect(result).toEqual(items);
  });

  it('覆盖旧列表', () => {
    setKnowledgeItems([makeKbItem(1, '旧知识库')]);
    const newItems = [makeKbItem(2, '新知识库')];
    setKnowledgeItems(newItems);
    const result = getKnowledgeItems('');
    expect(result).toEqual(newItems);
  });
});

describe('buildKnowledgeItemsFromOptions', () => {
  it('从选项构建知识库面板项', () => {
    const options = [
      { id: 1, name: '知识库A' },
      { id: 2, name: '知识库B' },
    ];
    const items = buildKnowledgeItemsFromOptions(options);
    expect(items.length).toBe(2);
    expect(items[0].id).toBe('knowledge:1');
    expect(items[0].kind).toBe('knowledge');
    expect(items[0].label).toBe('知识库A');
    expect(items[0].payload).toEqual({ knowledgeBaseId: 1 });
    expect(items[1].id).toBe('knowledge:2');
    expect(items[1].payload).toEqual({ knowledgeBaseId: 2 });
  });

  it('空选项返回空数组', () => {
    const items = buildKnowledgeItemsFromOptions([]);
    expect(items).toEqual([]);
  });

  it('构建后自动设置为当前列表', () => {
    const options = [{ id: 10, name: '测试知识库' }];
    buildKnowledgeItemsFromOptions(options);
    const result = getKnowledgeItems('');
    expect(result.length).toBe(1);
    expect(result[0].label).toBe('测试知识库');
  });
});

describe('getKnowledgeItems', () => {
  beforeEach(() => {
    setKnowledgeItems([
      makeKbItem(1, '前端知识库'),
      makeKbItem(2, '后端知识库'),
      makeKbItem(3, 'DevOps 知识库'),
      makeKbItem(4, '测试知识库'),
      makeKbItem(5, 'AI 知识库'),
    ]);
  });

  it('空查询返回所有知识库', () => {
    const items = getKnowledgeItems('');
    expect(items.length).toBe(5);
  });

  it('根据名称过滤', () => {
    const items = getKnowledgeItems('前端');
    expect(items.length).toBe(1);
    expect(items[0].label).toBe('前端知识库');
  });

  it('大小写不敏感', () => {
    const items = getKnowledgeItems('devops');
    expect(items.length).toBe(1);
    expect(items[0].label).toBe('DevOps 知识库');
  });

  it('无匹配时返回空数组', () => {
    const items = getKnowledgeItems('不存在的知识库');
    expect(items.length).toBe(0);
  });

  it('超过20条时截断', () => {
    const manyItems = Array.from({ length: 25 }, (_, i) =>
      makeKbItem(i, `知识库${i}`),
    );
    setKnowledgeItems(manyItems);
    const items = getKnowledgeItems('');
    expect(items.length).toBeLessThanOrEqual(20);
  });
});