// info 命令面板测试 — 验证文本模板命令
import { getCommandItems } from '../commandItems';

describe('getCommandItems', () => {
  it('共 3 个文本模板命令', () => {
    const items = getCommandItems('');
    expect(items.length).toBe(3);
  });

  it('所有命令都是 kind=command', () => {
    const items = getCommandItems('');
    for (const item of items) {
      expect(item.kind).toBe('command');
    }
  });

  it('包含预期模板', () => {
    const items = getCommandItems('');
    const labels = items.map((i) => i.label);
    expect(labels).toContain('总结内容');
    expect(labels).toContain('翻译内容');
    expect(labels).toContain('生成代码');
  });

  it('按查询过滤', () => {
    const items = getCommandItems('翻译');
    expect(items.length).toBe(1);
    expect(items[0].label).toBe('翻译内容');
  });
});
