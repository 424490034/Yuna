/**
 * channelWorkspaceRegistryCore 测试 — 覆盖去重、当前标记、目录过滤与白名单判定。
 */

import path from 'node:path';
import {
  collectRegisteredWorkspaces,
  findRegisteredWorkspace,
  isRegisteredWorkspaceRoot,
} from '../channelWorkspaceRegistryCore';

/** 构造目录判定 */
function exists(...roots: string[]): (root: string) => boolean {
  const set = new Set(roots.map((root) => path.resolve(root)));
  return (root) => set.has(path.resolve(root));
}

describe('collectRegisteredWorkspaces', () => {
  it('当前工作区在前，最近与窗口去重', () => {
    const current = 'D:/work/main';
    const result = collectRegisteredWorkspaces({
      snapshot: { root: current, recents: ['D:/work/api', current] },
      windowRoots: ['D:/work/api', 'D:/work/docs'],
      isDirectory: exists(current, 'D:/work/api', 'D:/work/docs'),
    });
    expect(result.map((item) => item.root)).toEqual([
      path.resolve(current),
      path.resolve('D:/work/api'),
      path.resolve('D:/work/docs'),
    ]);
    expect(result[0].isCurrent).toBe(true);
    expect(result[1].isCurrent).toBe(false);
  });

  it('过滤不存在目录', () => {
    const result = collectRegisteredWorkspaces({
      snapshot: { root: 'D:/work/main', recents: ['D:/missing'] },
      windowRoots: [],
      isDirectory: exists('D:/work/main'),
    });
    expect(result).toHaveLength(1);
    expect(result[0].root).toBe(path.resolve('D:/work/main'));
  });

  it('无当前工作区时只列最近与窗口', () => {
    const result = collectRegisteredWorkspaces({
      snapshot: { root: null, recents: ['D:/work/api'] },
      windowRoots: ['D:/work/docs'],
      isDirectory: exists('D:/work/api', 'D:/work/docs'),
    });
    expect(result.map((item) => item.name)).toEqual(['api', 'docs']);
    expect(result.every((item) => !item.isCurrent)).toBe(true);
  });
});

describe('工作区白名单判定', () => {
  const workspaces = [
    { root: path.resolve('D:/work/main'), name: 'main', isCurrent: true },
  ];

  it('已登记根命中（大小写/分隔符归一）', () => {
    expect(isRegisteredWorkspaceRoot('D:/work/main', workspaces)).toBe(true);
    expect(findRegisteredWorkspace('D:\\work\\main', workspaces)?.name).toBe('main');
  });

  it('未登记根拒绝', () => {
    expect(isRegisteredWorkspaceRoot('D:/work/other', workspaces)).toBe(false);
    expect(findRegisteredWorkspace('D:/work/other', workspaces)).toBeNull();
  });
});
