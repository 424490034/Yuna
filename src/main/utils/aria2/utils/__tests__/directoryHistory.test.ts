import {
  DIRECTORY_FAVORITE_LIMIT,
  addFavoriteDirectory,
  normalizeDirectoryKey,
  normalizeDirectoryList,
  removeDirectoryHistory,
  removeFavoriteDirectory,
  toggleFavoriteDirectory,
  updateDirectoryHistory,
} from '../directoryHistory';

describe('normalizeDirectoryKey', () => {
  it('去除空白并统一分隔符', () => {
    expect(normalizeDirectoryKey('  D:\\Downloads\\  ')).toBe('d:/downloads');
    expect(normalizeDirectoryKey('D://a///b')).toBe('d:/a/b');
    expect(normalizeDirectoryKey('D:/')).toBe('d:');
  });

  it('忽略大小写并保留根目录', () => {
    expect(normalizeDirectoryKey('D:/Media')).toBe('d:/media');
    expect(normalizeDirectoryKey('/')).toBe('/');
  });

  it('空目录返回空键', () => {
    expect(normalizeDirectoryKey('')).toBe('');
    expect(normalizeDirectoryKey('   ')).toBe('');
  });
});

describe('normalizeDirectoryList', () => {
  it('过滤空值与非字符串并按去重键保留首次展示路径', () => {
    const input: unknown[] = [' D:/Media ', 'd:\\media\\', '', '  ', 42, null];
    expect(normalizeDirectoryList(input)).toEqual(['D:/Media']);
  });

  it('非数组返回空列表', () => {
    expect(normalizeDirectoryList(undefined)).toEqual([]);
    expect(normalizeDirectoryList('D:/a')).toEqual([]);
    expect(normalizeDirectoryList({ a: 1 })).toEqual([]);
  });

  it('按数量截断且不修改原数组', () => {
    const input = ['D:/a', 'D:/b', 'D:/c'];
    const result = normalizeDirectoryList(input, 2);
    expect(result).toEqual(['D:/a', 'D:/b']);
    expect(input).toEqual(['D:/a', 'D:/b', 'D:/c']);
  });
});

describe('addFavoriteDirectory', () => {
  it('忽略重复目录并保留已有展示路径', () => {
    expect(addFavoriteDirectory(['D:/Media'], 'd:\\media\\')).toEqual([
      'D:/Media',
    ]);
  });

  it('追加新目录并忽略空目录', () => {
    expect(addFavoriteDirectory(['D:/a'], 'D:/b')).toEqual(['D:/a', 'D:/b']);
    expect(addFavoriteDirectory(['D:/a'], '   ')).toEqual(['D:/a']);
  });

  it('超出上限时保留最新目录', () => {
    let favorites: string[] = [];
    for (let index = 0; index < DIRECTORY_FAVORITE_LIMIT + 5; index += 1) {
      favorites = addFavoriteDirectory(favorites, `D:/dir-${index}`);
    }
    expect(favorites).toHaveLength(DIRECTORY_FAVORITE_LIMIT);
    expect(favorites[0]).toBe('D:/dir-5');
    expect(favorites[favorites.length - 1]).toBe(
      `D:/dir-${DIRECTORY_FAVORITE_LIMIT + 4}`,
    );
  });

  it('不修改入参', () => {
    const input = ['D:/a'];
    const result = addFavoriteDirectory(input, 'D:/b');
    expect(input).toEqual(['D:/a']);
    expect(result).not.toBe(input);
  });
});

describe('removeFavoriteDirectory', () => {
  it('按去重键移除目录', () => {
    expect(removeFavoriteDirectory(['D:/a', 'D:/b'], 'd:\\A\\')).toEqual([
      'D:/b',
    ]);
  });

  it('空目录保持列表不变且不修改入参', () => {
    const input = ['D:/a'];
    const result = removeFavoriteDirectory(input, '   ');
    expect(result).toEqual(['D:/a']);
    expect(input).toEqual(['D:/a']);
    expect(result).not.toBe(input);
  });

  it('尊重保留数量', () => {
    expect(
      removeFavoriteDirectory(['D:/a', 'D:/b', 'D:/c'], 'D:/c', 2),
    ).toEqual(['D:/a', 'D:/b']);
  });
});

describe('toggleFavoriteDirectory', () => {
  it('不存在时添加，存在时移除', () => {
    expect(toggleFavoriteDirectory(['D:/a'], 'D:/b')).toEqual([
      'D:/a',
      'D:/b',
    ]);
    expect(toggleFavoriteDirectory(['D:/a', 'D:/b'], 'd:\\a\\')).toEqual([
      'D:/b',
    ]);
  });

  it('空目录返回归一化列表', () => {
    expect(toggleFavoriteDirectory([' D:/a ', 'd:\\a'], '')).toEqual([
      'D:/a',
    ]);
  });
});

describe('removeDirectoryHistory', () => {
  it('按去重键移除历史并保持顺序', () => {
    expect(removeDirectoryHistory(['D:/a', 'D:/b', 'D:/c'], 'd:\\b')).toEqual([
      'D:/a',
      'D:/c',
    ]);
  });

  it('空目录与缺失历史返回归一化列表', () => {
    expect(removeDirectoryHistory(undefined, 'D:/a')).toEqual([]);
    expect(removeDirectoryHistory([' D:/a ', 'd:\\a'], '  ')).toEqual([
      'D:/a',
    ]);
  });

  it('不修改入参', () => {
    const input = ['D:/a', 'D:/b'];
    const result = removeDirectoryHistory(input, 'D:/a');
    expect(input).toEqual(['D:/a', 'D:/b']);
    expect(result).not.toBe(input);
  });
});

describe('updateDirectoryHistory', () => {
  it('去重、置顶并限制数量', () => {
    expect(
      updateDirectoryHistory(
        ['D:/downloads', 'D:/other'],
        'D:/downloads',
        2,
      ),
    ).toEqual(['D:/downloads', 'D:/other']);

    expect(
      updateDirectoryHistory(['D:/a', 'D:/b'], 'D:/c', 2),
    ).toEqual(['D:/c', 'D:/a']);
  });

  it('空目录保持原历史', () => {
    expect(updateDirectoryHistory(['D:/a'], '   ')).toEqual(['D:/a']);
  });
});
