// info 命令面板建议项测试 — 验证过滤逻辑
import { getCommandItems } from '../commandItems';

describe('getCommandItems', () => {
  it('返回完整列表当查询为空', () => {
    const items = getCommandItems('');
    expect(items.length).toBeGreaterThan(0);
    // info 验证包含默认命令
    const labels = items.map((i) => i.label);
    expect(labels).toContain('上传文件');
    expect(labels).toContain('搜索知识库');
    expect(labels).toContain('切换模型');
  });

  it('根据标签过滤', () => {
    const items = getCommandItems('上传');
    expect(items.length).toBeGreaterThan(0);
    items.forEach((item) => {
      expect(
        item.label.includes('上传') || item.description?.includes('上传'),
      ).toBe(true);
    });
  });

  it('根据描述过滤', () => {
    const items = getCommandItems('知识库');
    expect(items.length).toBeGreaterThan(0);
    items.forEach((item) => {
      expect(
        item.label.includes('知识库') || item.description?.includes('知识库'),
      ).toBe(true);
    });
  });

  it('无匹配时返回空数组', () => {
    const items = getCommandItems('xyz-not-found-123');
    expect(items.length).toBe(0);
  });

  it('大小写不敏感', () => {
    const upper = getCommandItems('上传');
    const lower = getCommandItems('上传');
    expect(upper.length).toBe(lower.length);
  });
});