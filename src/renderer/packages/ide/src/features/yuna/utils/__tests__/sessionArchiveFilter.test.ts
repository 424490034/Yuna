/** 会话归档三态筛选：顺序保持与非法值解析。 */
import {
  filterThreadRowsByArchive,
  parseSessionArchiveFilter,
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

  it('非法持久化值回落默认隐藏', () => {
    expect(parseSessionArchiveFilter('only')).toBe('only');
    expect(parseSessionArchiveFilter('show')).toBe('show');
    expect(parseSessionArchiveFilter('something-else')).toBe('default');
  });
});
