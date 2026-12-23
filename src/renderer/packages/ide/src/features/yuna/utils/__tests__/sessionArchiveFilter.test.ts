/** 会话归档三态筛选：顺序保持、空集合与窗口存储容错。 */
import {
  SESSION_ARCHIVE_FILTER_STORAGE_KEY,
  filterThreadRowsByArchive,
  parseSessionArchiveFilter,
  readSessionArchiveFilter,
  writeSessionArchiveFilter,
} from '../sessionArchiveFilter';

describe('sessionArchiveFilter', () => {
  /** 带顺序的测试会话。 */
  const rows = [{ id: 's1' }, { id: 's2' }, { id: 's3' }, { id: 's4' }];
  /** 归档集合。 */
  const archived = new Set(['s2', 's4']);

  it('默认隐藏归档、显示归档保持原序、仅归档只留下归档行', () => {
    expect(filterThreadRowsByArchive(rows, archived, 'default').map((row) => row.id)).toEqual(['s1', 's3']);
    expect(filterThreadRowsByArchive(rows, archived, 'show').map((row) => row.id)).toEqual(['s1', 's2', 's3', 's4']);
    expect(filterThreadRowsByArchive(rows, archived, 'only').map((row) => row.id)).toEqual(['s2', 's4']);
  });

  it('非法持久化值回落默认隐藏，存储异常不向调用方抛出', () => {
    expect(parseSessionArchiveFilter('only')).toBe('only');
    expect(parseSessionArchiveFilter('show')).toBe('show');
    expect(parseSessionArchiveFilter('something-else')).toBe('default');
    expect(readSessionArchiveFilter({ getItem: () => { throw new Error('denied'); } })).toBe('default');
    expect(() => writeSessionArchiveFilter('only', { setItem: () => { throw new Error('denied'); } })).not.toThrow();
  });

  it('使用窗口存储键往返保存三态值', () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
    };
    writeSessionArchiveFilter('only', storage);
    expect(values.get(SESSION_ARCHIVE_FILTER_STORAGE_KEY)).toBe('only');
    expect(readSessionArchiveFilter(storage)).toBe('only');
  });
});
