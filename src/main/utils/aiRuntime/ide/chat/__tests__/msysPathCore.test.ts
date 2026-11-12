/**
 * msysPathCore 单测：MSYS 盘符别名归一为 `盘符:/路径`。
 */

import { normalizeMsysDrivePath } from '../msysPathCore';

describe('normalizeMsysDrivePath · 可归一', () => {
  it.each([
    ['/c/x', 'C:/x'],
    ['/c/Users/Sir/a.ts', 'C:/Users/Sir/a.ts'],
    ['/mnt/c/x', 'C:/x'],
    ['/mnt/d/code/me', 'D:/code/me'],
    ['/c', 'C:/'],
    ['/mnt/c', 'C:/'],
    ['/C/Users', 'C:/Users'],
    ['/MNT/C/Users', 'C:/Users'],
    ['/c/Users/', 'C:/Users/'],
  ])('%s → %s', (input, expected) => {
    expect(normalizeMsysDrivePath(input, 'win32')).toBe(expected);
  });
});

describe('normalizeMsysDrivePath · 不可归一', () => {
  it.each([
    '/cd/x',
    '/mnt/cd/x',
    '/mnt',
    '/mnt/',
    '/',
    '//server/share',
    'C:\\a',
    'c:/a',
    'C:',
    'relative/x',
    './c/x',
  ])('%s → null', (input) => {
    expect(normalizeMsysDrivePath(input, 'win32')).toBeNull();
  });
});

describe('normalizeMsysDrivePath · 平台', () => {
  it('非 win32 平台直通（返回 null，调用方保持原值）', () => {
    expect(normalizeMsysDrivePath('/c/x', 'linux')).toBeNull();
    expect(normalizeMsysDrivePath('/mnt/c/x', 'darwin')).toBeNull();
  });
});
