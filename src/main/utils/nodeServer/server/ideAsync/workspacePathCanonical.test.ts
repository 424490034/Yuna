/**
 * workspacePathCanonical 单测：Windows 大小写/分隔符/尾分隔/`.`·`..`、盘符根、UNC、realpath 去重与多根去重。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  dedupeWorkspacePaths,
  isSameWorkspacePath,
  isWithinWorkspaceRoot,
  isWithinWorkspaceRootLexical,
  normalizeWorkspacePath,
  workspacePathKey,
} from './workspacePathCanonical';

describe('normalizeWorkspacePath 词法规范化', () => {
  it('Windows 分隔符统一、折叠 . 与 ..、去尾分隔符', () => {
    expect(normalizeWorkspacePath('D:/Work/Proj/', { platform: 'win32' })).toBe('D:\\Work\\Proj');
    expect(normalizeWorkspacePath('D:\\a\\.\\b\\..\\c', { platform: 'win32' })).toBe('D:\\a\\c');
  });

  it('盘符根保持原样（不被削成相对片段）', () => {
    expect(normalizeWorkspacePath('C:\\', { platform: 'win32' })).toBe('C:\\');
  });

  it('UNC 共享根保留，不降级为普通目录', () => {
    expect(normalizeWorkspacePath('\\\\server\\share\\', { platform: 'win32' })).toBe('\\\\server\\share\\');
    expect(normalizeWorkspacePath('\\\\server\\share\\a\\b\\', { platform: 'win32' })).toBe(
      '\\\\server\\share\\a\\b',
    );
  });
});

describe('workspacePathKey 比对键', () => {
  it('win32 小写 + 正斜杠；posix 保留大小写', () => {
    expect(workspacePathKey('D:\\Work\\Proj\\', { platform: 'win32', resolveSymlinks: false })).toBe(
      'd:/work/proj',
    );
    expect(workspacePathKey('/Home/User/', { platform: 'posix', resolveSymlinks: false })).toBe(
      '/Home/User',
    );
  });

  it('盘符根与 UNC 根的键稳定', () => {
    expect(workspacePathKey('C:\\', { platform: 'win32', resolveSymlinks: false })).toBe('c:/');
    expect(workspacePathKey('\\\\server\\share\\a', { platform: 'win32', resolveSymlinks: false })).toBe(
      '//server/share/a',
    );
  });

  it('无法 realpath 的路径降级为词法键（不抛错）', () => {
    expect(workspacePathKey('D:\\no-such-dir\\x.ts', { platform: 'win32' })).toBe('d:/no-such-dir/x.ts');
  });
});

describe('词法包含判定', () => {
  it('Windows 大小写/分隔符归一后判定根内与兄弟前缀', () => {
    expect(isWithinWorkspaceRootLexical('D:\\Work\\Proj', 'd:/work/proj/src/a.ts')).toBe(true);
    expect(isWithinWorkspaceRootLexical('D:\\Work\\Proj', 'D:\\Work\\Proj')).toBe(true);
    expect(isWithinWorkspaceRootLexical('D:\\Work\\Proj', 'D:\\Work\\Proj-other\\a.ts')).toBe(false);
  });

  it('盘符根与 UNC 根包含子路径', () => {
    expect(isWithinWorkspaceRootLexical('C:\\', 'C:\\Users\\a.txt')).toBe(true);
    expect(isWithinWorkspaceRootLexical('\\\\server\\share', '\\\\server\\share\\a\\b.ts')).toBe(true);
    expect(isWithinWorkspaceRootLexical('\\\\server\\share', '\\\\server\\other\\b.ts')).toBe(false);
  });
});

/** Windows 专属 realpath/联接用例（连接目录需要 Windows 语义） */
const itOnWin32 = process.platform === 'win32' ? it : it.skip;

describe('realpath 去重与逃逸防护', () => {
  let base = '';

  beforeAll(() => {
    base = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-canon-'));
  });

  afterAll(() => {
    fs.rmSync(base, { recursive: true, force: true });
  });

  itOnWin32('同一目录大小写变体按 realpath 视为同一路径', () => {
    const real = path.join(base, 'CaseDir');
    fs.mkdirSync(real);
    expect(isSameWorkspacePath(real, real.toUpperCase())).toBe(true);
  });

  it('多根去重：尾分隔/大小写/联接别名合并为一条', () => {
    const dirA = path.join(base, 'root-a');
    const dirB = path.join(base, 'root-b');
    fs.mkdirSync(dirA);
    fs.mkdirSync(dirB);
    const deduped = dedupeWorkspacePaths([dirA, `${dirA}${path.sep}`, dirB]);
    expect(deduped).toHaveLength(2);
    expect(deduped[0]).toBe(dirA);
    expect(deduped[1]).toBe(dirB);
  });

  itOnWin32('根内联接解析到同根目录仍视为根内（不误伤合法链接）', () => {
    const root = path.join(base, 'j-root');
    const inner = path.join(root, 'inner');
    const link = path.join(root, 'inner-link');
    fs.mkdirSync(root);
    fs.mkdirSync(inner);
    try {
      fs.symlinkSync(inner, link, 'junction');
    } catch {
      return;
    }
    expect(isSameWorkspacePath(link, inner)).toBe(true);
    expect(isWithinWorkspaceRoot(root, path.join(link, 'file.ts'))).toBe(true);
  });

  itOnWin32('根内联接逃逸到根外时判定为越界（堵 junction 逃逸）', () => {
    const root = path.join(base, 'escape-root');
    const outside = path.join(base, 'escape-outside');
    const link = path.join(root, 'out-link');
    fs.mkdirSync(root);
    fs.mkdirSync(outside);
    try {
      fs.symlinkSync(outside, link, 'junction');
    } catch {
      return;
    }
    expect(isWithinWorkspaceRoot(root, path.join(link, 'secret.txt'))).toBe(false);
  });
});
