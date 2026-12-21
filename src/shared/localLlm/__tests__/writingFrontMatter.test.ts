/**
 * 设定条目 front matter 解析与格式化测试。
 */
import {
  formatBibleEntry,
  parseBibleEntry,
} from '../writingFrontMatter';

describe('writingFrontMatter', () => {
  it('解析设定条目的 front matter 与正文', () => {
    const text = [
      '---',
      'name: Wren',
      'kind: character',
      'aliases: [The lamplighter, "Wren, the bold"]',
      'triggers:',
      '  - lighthouse',
      '  - lamp',
      'priority: 80',
      'always: true',
      '---',
      'A stubborn young lamplighter.',
    ].join('\n');
    const entry = parseBibleEntry('wren', text);
    expect(entry).toMatchObject({
      id: 'wren',
      name: 'Wren',
      kind: 'character',
      aliases: ['The lamplighter', 'Wren, the bold'],
      triggers: ['lighthouse', 'lamp'],
      priority: 80,
      always: true,
      body: 'A stubborn young lamplighter.',
    });
    expect(entry.problems).toEqual([]);
  });

  it('格式化的条目可再次解析并保留未知 front matter 行', () => {
    const original = '---\nname: Old\nkind: place\ncustom: kept\n---\nbody';
    const formatted = formatBibleEntry(
      {
        name: 'Lighthouse',
        kind: 'place',
        aliases: ['The Lamp'],
        triggers: ['sea'],
        priority: 60,
        always: false,
        body: 'On the cliff.',
      },
      original,
    );
    expect(formatted).toContain('custom: kept');
    const parsed = parseBibleEntry('lh', formatted);
    expect(parsed).toMatchObject({
      name: 'Lighthouse',
      kind: 'place',
      aliases: ['The Lamp'],
      triggers: ['sea'],
      priority: 60,
      always: false,
      body: 'On the cliff.',
    });
  });

  it('无法理解的字段记入 problems 而不抛错', () => {
    const entry = parseBibleEntry('x', '---\nkind: dragon\npriority: abc\n---\nbody');
    expect(entry.kind).toBe('other');
    expect(entry.priority).toBe(50);
    expect(entry.problems.length).toBeGreaterThan(0);
  });
});
