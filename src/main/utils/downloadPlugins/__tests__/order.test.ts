import {
  buildOrderSettings,
  comparePluginDefaultOrder,
  isDownloadPluginHookName,
  normalizeHookRanks,
  normalizePluginIdList,
  resolvePluginIdOrder,
  sortByPluginOrder,
} from '../order';

describe('download plugin order helpers', () => {
  it('归一化插件标识列表并忽略非法值', () => {
    expect(
      normalizePluginIdList([' b ', 'a', 'b', '', 1, null, '   ']),
    ).toEqual(['b', 'a']);
    expect(normalizePluginIdList('a')).toEqual([]);
    expect(normalizePluginIdList(undefined)).toEqual([]);
  });

  it('归一化按钩子排序覆盖并忽略未知钩子', () => {
    expect(
      normalizeHookRanks({
        beforeCreate: [' b ', 'b', 'a'],
        afterComplete: [],
        unknownHook: ['c'],
      }),
    ).toEqual({ beforeCreate: ['b', 'a'] });
    expect(normalizeHookRanks(null)).toEqual({});
  });

  it('识别合法钩子名称', () => {
    expect(isDownloadPluginHookName('beforeCreate')).toBe(true);
    expect(isDownloadPluginHookName('afterComplete')).toBe(true);
    expect(isDownloadPluginHookName('unknown')).toBe(false);
    expect(isDownloadPluginHookName(1)).toBe(false);
  });

  it('默认排序内置优先，其次名称与标识', () => {
    const entries = [
      { id: 'external.z', name: 'Alpha', builtin: false },
      { id: 'builtin.b', name: 'Beta', builtin: true },
      { id: 'builtin.a', name: 'Beta', builtin: true },
      { id: 'external.a', name: 'Zeta', builtin: false },
    ];
    expect([...entries].sort(comparePluginDefaultOrder).map((item) => item.id))
      .toEqual([
        'builtin.a',
        'builtin.b',
        'external.z',
        'external.a',
      ]);
  });

  it('已保存顺序优先，未知标识忽略，剩余按默认规则追加', () => {
    const entries = [
      { id: 'builtin.a', name: 'A', builtin: true },
      { id: 'builtin.b', name: 'B', builtin: true },
      { id: 'external.c', name: 'C', builtin: false },
    ];
    expect(
      resolvePluginIdOrder(entries, ['external.c', 'missing', 'builtin.a']),
    ).toEqual(['external.c', 'builtin.a', 'builtin.b']);
  });

  it('按顺序稳定排列条目', () => {
    const entries = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(sortByPluginOrder(entries, ['c', 'a']).map((item) => item.id))
      .toEqual(['c', 'a', 'b']);
  });

  it('构造排序设置时清理未知标识并标记自定义状态', () => {
    const entries = [
      { id: 'builtin.a', name: 'A', builtin: true },
      { id: 'builtin.b', name: 'B', builtin: true },
    ];
    expect(
      buildOrderSettings(
        entries,
        ['external.unknown', 'builtin.b'],
        { beforeCreate: ['builtin.a', 'external.unknown'] },
      ),
    ).toEqual({
      order: ['builtin.b', 'builtin.a'],
      hookRanks: { beforeCreate: ['builtin.a'] },
      customized: true,
    });
    expect(buildOrderSettings(entries, ['external.unknown'], {})).toEqual({
      order: ['builtin.a', 'builtin.b'],
      hookRanks: {},
      customized: false,
    });
  });
});
