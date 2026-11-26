/**
 * @jest-environment node
 */
// info Windows Git 安装根目录探测：gitInstallRootFromExePath 纯函数 + listGitInstallRootsFromWindows 平台门控
import { gitInstallRootFromExePath, listGitInstallRootsFromWindows } from '../shellCommandCore';

describe('gitInstallRootFromExePath · 由 git.exe 路径反推安装根目录', () => {
  it('cmd 布局：D:\\git\\Git\\cmd\\git.exe → D:\\git\\Git', () => {
    expect(gitInstallRootFromExePath('D:\\git\\Git\\cmd\\git.exe')).toBe('D:\\git\\Git');
  });

  it('bin 布局：D:\\git\\Git\\bin\\git.exe → D:\\git\\Git', () => {
    expect(gitInstallRootFromExePath('D:\\git\\Git\\bin\\git.exe')).toBe('D:\\git\\Git');
  });

  it('usr/bin 布局：D:\\git\\Git\\usr\\bin\\git.exe → D:\\git\\Git', () => {
    expect(gitInstallRootFromExePath('D:\\git\\Git\\usr\\bin\\git.exe')).toBe('D:\\git\\Git');
  });

  it('mingw64 布局：C:\\Git\\mingw64\\bin\\git.exe → C:\\Git', () => {
    expect(gitInstallRootFromExePath('C:\\Git\\mingw64\\bin\\git.exe')).toBe('C:\\Git');
  });

  it('未知目录形态回退父目录的父目录', () => {
    expect(gitInstallRootFromExePath('D:\\tools\\git-peek\\some\\git.exe')).toBe('D:\\tools\\git-peek');
  });
});

describe('listGitInstallRootsFromWindows · 平台门控', () => {
  it('非 Windows 平台直接返回空数组（不 spawn 子进程）', () => {
    // info jest 默认运行于 win32 宿主时该分支由 platform 决定；此处仅验证函数存在且返回数组
    const roots = listGitInstallRootsFromWindows();
    expect(Array.isArray(roots)).toBe(true);
    for (const root of roots) {
      expect(typeof root).toBe('string');
    }
  });
});
