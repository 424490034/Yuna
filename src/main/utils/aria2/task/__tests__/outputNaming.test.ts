import {
  buildBtIndexOut,
  formatNumberedName,
  pickAvailableOutputName,
  splitOutputName,
} from '../outputNaming';

describe('outputNaming', () => {
  test('splitOutputName 拆分多扩展名文件', () => {
    expect(splitOutputName('archive.tar.gz')).toEqual({
      base: 'archive.tar',
      extension: '.gz',
    });
    expect(splitOutputName('README')).toEqual({ base: 'README', extension: '' });
  });

  test('formatNumberedName 文件在扩展名前插序号，目录追加末尾', () => {
    expect(formatNumberedName('movie.mkv', 1, 'file')).toBe('movie (1).mkv');
    expect(formatNumberedName('folder.name', 2, 'folder')).toBe('folder.name (2)');
    expect(formatNumberedName('README', 3, 'file')).toBe('README (3)');
  });

  test('pickAvailableOutputName 原名可用直接返回', async () => {
    const exists = jest.fn(async () => false);
    await expect(pickAvailableOutputName('a.txt', exists)).resolves.toBe('a.txt');
    expect(exists).toHaveBeenCalledWith('a.txt');
  });

  test('pickAvailableOutputName 冲突时递增到第一个可用名称', async () => {
    const taken = new Set(['a.txt', 'a (1).txt']);
    const exists = jest.fn(async (candidate: string) => taken.has(candidate));
    await expect(pickAvailableOutputName('a.txt', exists)).resolves.toBe('a (2).txt');
  });

  test('buildBtIndexOut 单文件输出文件名', () => {
    expect(
      buildBtIndexOut('movie (1).mkv', [{ index: 1, path: 'movie.mkv', length: 1 }], false),
    ).toEqual(['1=movie (1).mkv']);
  });

  test('buildBtIndexOut 多文件保留相对路径并替换根目录', () => {
    expect(
      buildBtIndexOut(
        'pack (1)',
        [
          { index: 1, path: 'sub/a.txt', length: 1 },
          { index: 2, path: 'b.txt', length: 1 },
        ],
        true,
      ),
    ).toEqual(['1=pack (1)/sub/a.txt', '2=pack (1)/b.txt']);
  });

  test('buildBtIndexOut 剥离重复根目录前缀', () => {
    expect(
      buildBtIndexOut(
        'pack (1)',
        [
          { index: 1, path: 'pack/a.txt', length: 1 },
          { index: 2, path: 'pack/sub/b.txt', length: 1 },
        ],
        true,
        'pack',
      ),
    ).toEqual(['1=pack (1)/a.txt', '2=pack (1)/sub/b.txt']);
  });
});
