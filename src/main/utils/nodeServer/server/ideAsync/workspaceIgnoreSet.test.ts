/**
 * workspaceIgnoreSet 单测：默认忽略集单一来源、规范化去重与平台大小写语义。
 */

import {
  DEFAULT_WORKSPACE_IGNORE_DIRS,
  isIgnoredDirName,
  normalizeIgnoreDirNames,
} from './workspaceIgnoreSet';

describe('DEFAULT_WORKSPACE_IGNORE_DIRS 默认忽略集', () => {
  it('覆盖依赖/产物/版本控制/缓存噪音目录', () => {
    for (const name of ['node_modules', '.git', '.hg', '.svn', '.jj', 'dist', 'out', 'build', 'coverage']) {
      expect(DEFAULT_WORKSPACE_IGNORE_DIRS).toContain(name);
    }
  });
});

describe('normalizeIgnoreDirNames 规范化', () => {
  it('去首尾空白、丢空项并去重', () => {
    expect(normalizeIgnoreDirNames([' node_modules ', '', '.git', 'node_modules'], 'posix')).toEqual([
      'node_modules',
      '.git',
    ]);
  });

  it('win32 大小写不敏感去重；posix 大小写敏感', () => {
    expect(normalizeIgnoreDirNames(['Node_Modules', 'node_modules'], 'win32')).toEqual(['Node_Modules']);
    expect(normalizeIgnoreDirNames(['Node_Modules', 'node_modules'], 'posix')).toEqual([
      'Node_Modules',
      'node_modules',
    ]);
  });

  it('undefined 入参返回空数组', () => {
    expect(normalizeIgnoreDirNames(undefined, 'win32')).toEqual([]);
  });
});

describe('isIgnoredDirName 目录名匹配', () => {
  const ignore = new Set(['node_modules', '.git']);

  it('精确命中', () => {
    expect(isIgnoredDirName('node_modules', ignore, 'posix')).toBe(true);
    expect(isIgnoredDirName('src', ignore, 'posix')).toBe(false);
  });

  it('win32 大小写不敏感；posix 不命中', () => {
    expect(isIgnoredDirName('NODE_MODULES', ignore, 'win32')).toBe(true);
    expect(isIgnoredDirName('NODE_MODULES', ignore, 'posix')).toBe(false);
  });

  it('空名不命中', () => {
    expect(isIgnoredDirName('', ignore, 'win32')).toBe(false);
  });
});
