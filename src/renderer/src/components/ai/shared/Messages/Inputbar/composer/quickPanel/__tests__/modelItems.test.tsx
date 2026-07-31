// info 模型建议项测试 — 验证 setModelItems 和过滤逻辑
import { getModelItems, setModelItems } from '../modelItems';

describe('modelItems', () => {
  beforeEach(() => {
    // info 重置模型列表
    setModelItems([]);
  });

  it('返回空列表当没有模型', () => {
    const items = getModelItems('');
    expect(items.length).toBe(0);
  });

  it('返回缓存的模型列表', () => {
    setModelItems([
      { id: 'model-1', kind: 'model', label: 'Claude-3.5', promptText: 'Claude-3.5' },
      { id: 'model-2', kind: 'model', label: 'GPT-4o', promptText: 'GPT-4o' },
    ]);
    const items = getModelItems('');
    expect(items.length).toBe(2);
  });

  it('根据查询过滤', () => {
    setModelItems([
      { id: 'model-1', kind: 'model', label: 'Claude-3.5', promptText: 'Claude-3.5' },
      { id: 'model-2', kind: 'model', label: 'GPT-4o', promptText: 'GPT-4o' },
    ]);
    const items = getModelItems('Claude');
    expect(items.length).toBe(1);
    expect(items[0].label).toBe('Claude-3.5');
  });

  it('限制返回数量为 20', () => {
    const models = Array.from({ length: 30 }, (_, i) => ({
      id: `model-${i}`,
      kind: 'model' as const,
      label: `Model-${i}`,
      promptText: `Model-${i}`,
    }));
    setModelItems(models);
    const items = getModelItems('');
    expect(items.length).toBe(20);
  });
});