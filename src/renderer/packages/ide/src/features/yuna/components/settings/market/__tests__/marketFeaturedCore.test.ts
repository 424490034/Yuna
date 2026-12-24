/**
 * marketFeaturedCore 单测：精选索引宽松校验与按 tab 取数。
 */

import {
  parseFeaturedIndex,
  pickFeatured,
} from '../../../../../../../../agent-chat/src/components/settings/market/marketFeaturedCore';

describe('parseFeaturedIndex', () => {
  it('保留合法条目并丢弃缺字段条目', () => {
    const index = parseFeaturedIndex({
      skills: [
        {
          id: 'a',
          name: 'A',
          description: 'desc',
          badges: ['精选', 1],
          url: 'https://example.com/a',
        },
        { id: 'b', name: 'B' },
      ],
      mcp: [],
    });
    expect(index.skills).toHaveLength(1);
    expect(index.skills[0]).toEqual({
      id: 'a',
      name: 'A',
      description: 'desc',
      badges: ['精选'],
      url: 'https://example.com/a',
    });
    expect(index.mcp).toEqual([]);
    expect(index.plugins).toEqual([]);
  });

  it('非对象输入返回空索引', () => {
    expect(parseFeaturedIndex(null)).toEqual({
      skills: [],
      mcp: [],
      plugins: [],
    });
    expect(parseFeaturedIndex('bad')).toEqual({
      skills: [],
      mcp: [],
      plugins: [],
    });
  });
});

describe('pickFeatured', () => {
  it('按 tab 返回对应列表', () => {
    const index = parseFeaturedIndex({
      skills: [{ id: 's', name: 'S', url: 'https://example.com/s' }],
      mcp: [{ id: 'm', name: 'M', url: 'https://example.com/m' }],
    });
    expect(pickFeatured(index, 'skills').map((item) => item.id)).toEqual(['s']);
    expect(pickFeatured(index, 'mcp').map((item) => item.id)).toEqual(['m']);
    expect(pickFeatured(index, 'plugins')).toEqual([]);
  });
});
