// info filesystem 内置 server 默认允许目录测试
// info 覆盖：Windows 盘根收集、默认 roots 包含家目录与全部现存盘根

import os from 'node:os';
import path from 'node:path';
import {
  collectWindowsDriveRoots,
  defaultBuiltinMcpSettings,
  defaultFilesystemAllowedRoots,
} from '../builtinSettings';

/** 强制 process.platform 为指定值（测试结束恢复） */
function withPlatform(platform: string, fn: () => void): void {
  const original = process.platform;
  Object.defineProperty(process, 'platform', { value: platform });
  try {
    fn();
  } finally {
    Object.defineProperty(process, 'platform', { value: original });
  }
}

describe('collectWindowsDriveRoots', () => {
  it('仅收集探测函数返回 true 的盘符根', () => {
    const roots = collectWindowsDriveRoots((p) => p === 'C:\\' || p === 'D:\\');
    expect(roots).toEqual(['C:\\', 'D:\\']);
  });

  it('无任何存在盘时返回空列表', () => {
    const roots = collectWindowsDriveRoots(() => false);
    expect(roots).toEqual([]);
  });
});

describe('defaultFilesystemAllowedRoots', () => {
  it('win32 下包含家目录与全部现存盘根（用户工作区在其他盘不再被拒）', () => {
    withPlatform('win32', () => {
      const roots = defaultFilesystemAllowedRoots();
      expect(roots).toContain(os.homedir());
      // info 本机真实存在的盘根（如 C:\）应被包含
      expect(roots).toContain('C:\\');
    });
  });

  it('posix 下包含家目录与文件系统根', () => {
    withPlatform('linux', () => {
      const roots = defaultFilesystemAllowedRoots();
      expect(roots).toContain(os.homedir());
      // info Windows 宿主上强制 linux 平台时，根目录取 cwd 所在盘根
      expect(roots).toContain(path.parse(process.cwd()).root || '/');
    });
  });
});

describe('defaultBuiltinMcpSettings', () => {
  it('filesystem.allowedRoots 使用扩充后的默认目录', () => {
    withPlatform('win32', () => {
      const settings = defaultBuiltinMcpSettings();
      expect(settings.filesystem.allowedRoots).toEqual(
        defaultFilesystemAllowedRoots(),
      );
      // info 家目录所在盘根必须覆盖（等价旧默认行为）
      const homeDrive = path.parse(os.homedir()).root;
      expect(settings.filesystem.allowedRoots).toContain(homeDrive);
    });
  });
});
