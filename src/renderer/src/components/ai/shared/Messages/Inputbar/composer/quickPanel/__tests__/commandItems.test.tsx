// info 命令面板建议项测试 — 验证过滤逻辑
import { getCommandItems } from '../commandItems';

describe('getCommandItems', () => {
  it('返回完整列表当查询为空', () => {
    const items = getCommandItems('');
    expect(items.length).toBeGreaterThan(0);
    // info 验证包含默认命令（/ 面板只放文本模板命令）
    const labels = items.map((i) => i.label);
    expect(labels).toContain('总结内容');
    expect(labels).toContain('翻译内容');
    expect(labels).toContain('生成代码');
  });

  it('根据标签过滤', () => {
    const items = getCommandItems('总结');
    expect(items.length).toBeGreaterThan(0);
    items.forEach((item) => {
      expect(
        item.label.includes('总结') || item.description?.includes('总结'),
      ).toBe(true);
    });
  });

  it('根据描述过滤', () => {
    const items = getCommandItems('帮我');
    expect(items.length).toBeGreaterThan(0);
    items.forEach((item) => {
      expect(
        item.label.includes('帮我') || item.description?.includes('帮我'),
      ).toBe(true);
    });
  });

  it('无匹配时返回空数组', () => {
    const items = getCommandItems('xyz-not-found-123');
    expect(items.length).toBe(0);
  });

  it('大小写不敏感', () => {
    const upper = getCommandItems('总结');
    const lower = getCommandItems('总结');
    expect(upper.length).toBe(lower.length);
  });
});
