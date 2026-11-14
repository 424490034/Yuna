/**
 * workspaceWindowRootRegistry 单测 — 注册表枚举、平台窗口标记与按条目组装 folder。
 *
 * 覆盖：非空根枚举、平台窗口标记/取消、空条目退化、目录与文件身份下的参考记忆读取。
 */

import path from 'node:path';
import {
  buildFoldersForWindowEntry,
  clearWindowRootsForTest,
  isPlatformWindow,
  listRegisteredWindowRoots,
  markPlatformWindow,
  registerWindowRoot,
  unmarkPlatformWindow,
} from '../workspaceWindowRoots';

afterEach(() => {
  clearWindowRootsForTest();
});

describe('listRegisteredWindowRoots 已登记工作区枚举', () => {
  it('仅枚举非空根窗口，空根与未登记窗口不出现', () => {
    registerWindowRoot('win-a', 'D:/work/proj-a');
    registerWindowRoot('win-empty', null);
    registerWindowRoot('win-file', 'D:/work/ws-main', 'D:/saved/team.yuna-workspace');
    expect(listRegisteredWindowRoots()).toEqual([
      { yunaWinId: 'win-a', root: path.resolve('D:/work/proj-a') },
      { yunaWinId: 'win-file', root: path.resolve('D:/work/ws-main') },
    ]);
  });
});

describe('平台窗口标记', () => {
  it('markPlatformWindow 标记生效，unmarkPlatformWindow 取消标记', () => {
    expect(isPlatformWindow('win-p')).toBe(false);
    markPlatformWindow('win-p');
    expect(isPlatformWindow('win-p')).toBe(true);
    unmarkPlatformWindow('win-p');
    expect(isPlatformWindow('win-p')).toBe(false);
  });

  it('平台窗口标记不影响注册表条目读取', () => {
    registerWindowRoot('win-p', 'D:/work/proj-a');
    markPlatformWindow('win-p');
    expect(listRegisteredWindowRoots()).toEqual([
      { yunaWinId: 'win-p', root: path.resolve('D:/work/proj-a') },
    ]);
  });
});

describe('buildFoldersForWindowEntry 按窗口条目组装 folder', () => {
  it('空根条目退化为空列表', () => {
    const folders = buildFoldersForWindowEntry(
      { root: null, recents: [], refsByProject: {}, untitledConfigPath: null },
      { root: null, configPath: null },
    );
    expect(folders).toEqual([]);
  });

  it('目录挂载按 folder 身份取参考记忆', () => {
    const folders = buildFoldersForWindowEntry(
      {
        root: 'D:/work/proj-a',
        recents: [],
        refsByProject: { 'folder:d:/work/proj-a': ['D:/code/ref-a'] },
        untitledConfigPath: null,
      },
      { root: path.resolve('D:/work/proj-a'), configPath: null },
    );
    expect(folders.map((f) => f.rootKey)).toEqual(['main', 'd:/code/ref-a']);
  });

  it('文件挂载按 file 身份取参考记忆', () => {
    const folders = buildFoldersForWindowEntry(
      {
        root: 'D:/work/ws-main',
        recents: [],
        refsByProject: { 'file:d:/saved/team.yuna-workspace': ['D:/code/ref-b'] },
        untitledConfigPath: null,
      },
      {
        root: path.resolve('D:/work/ws-main'),
        configPath: path.resolve('D:/saved/team.yuna-workspace'),
      },
    );
    expect(folders.map((f) => f.rootKey)).toEqual(['main', 'd:/code/ref-b']);
  });
});
