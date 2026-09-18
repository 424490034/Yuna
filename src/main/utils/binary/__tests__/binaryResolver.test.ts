/**
 * @jest-environment node
 */
// binaryResolver 二进制路径解析单元测试

jest.mock('fs', () => {
  const actual = jest.requireActual('fs');
  return {
    ...actual,
    existsSync: jest.fn().mockImplementation(actual.existsSync),
  };
});

import { existsSync } from 'fs';
import { resolve } from 'path';
import {
  getBinaryName,
  getBinaryPath,
  isBinaryExists,
  getBundledBinariesDir,
  getBundledBinDir,
} from '../binaryResolver';

describe('binaryResolver', () => {
  const originalPlatform = process.platform;

  afterEach(() => {
    Object.defineProperty(process, 'platform', {
      value: originalPlatform,
      configurable: true,
    });
    Reflect.deleteProperty(process, 'resourcesPath');
    (existsSync as jest.Mock).mockImplementation(jest.requireActual('fs').existsSync);
  });

  describe('getBinaryName', () => {
    it('should add .exe on Windows', () => {
      Object.defineProperty(process, 'platform', {
        value: 'win32',
        configurable: true,
      });
      expect(getBinaryName('rg')).toBe('rg.exe');
    });
    it('should not add .exe on non-Windows', () => {
      Object.defineProperty(process, 'platform', {
        value: 'linux',
        configurable: true,
      });
      expect(getBinaryName('rg')).toBe('rg');
    });
    it('should handle macOS', () => {
      Object.defineProperty(process, 'platform', {
        value: 'darwin',
        configurable: true,
      });
      expect(getBinaryName('node')).toBe('node');
    });
  });

  describe('getBinaryPath', () => {
    it('should return null for nonexistent binary', () => {
      expect(getBinaryPath('__nonexistent_binary__')).toBeNull();
    });
  });

  describe('isBinaryExists', () => {
    it('should return false for nonexistent binary', () => {
      expect(isBinaryExists('__nonexistent_binary__')).toBe(false);
    });
  });

  describe('getBundledBinariesDir', () => {
    it('should return a path containing resources and binaries', () => {
      const dir = getBundledBinariesDir();
      expect(dir).toContain('resources');
      expect(dir).toContain('binaries');
    });
    it('should include platform-arch in the path', () => {
      const dir = getBundledBinariesDir();
      expect(dir).toContain(process.platform + '-' + process.arch);
    });
    it('should fall back to binaries root when platform subdir missing (win32 packaged flattened)', () => {
      Object.defineProperty(process, 'resourcesPath', {
        value: resolve('C:/fake/resources'),
        configurable: true,
      });
      // 模拟 <platform> 子目录不存在但平铺根目录存在（win32 打包形态）
      (existsSync as jest.Mock).mockImplementation(
        (p: string) => resolve('C:/fake/resources/binaries') === resolve(String(p)),
      );
      expect(getBundledBinariesDir()).toBe(resolve('C:/fake/resources/binaries'));
    });
    it('should fall back to repo resources dir when packaged binaries missing (electron dev)', () => {
      Object.defineProperty(process, 'resourcesPath', {
        value: resolve('C:/fake/electron/dist/resources'),
        configurable: true,
      });
      // 模拟 electron dev：resourcesPath 下无任何 binaries 目录 → 回退仓库路径
      (existsSync as jest.Mock).mockReturnValue(false);
      const dir = getBundledBinariesDir();
      expect(dir).toContain('resources');
      expect(dir).toContain('binaries');
      expect(dir).toContain(process.platform + '-' + process.arch);
    });
  });

  describe('getBundledBinDir', () => {
    it('should return a path containing resources and bin', () => {
      const dir = getBundledBinDir();
      expect(dir).toContain('resources');
      expect(dir).toContain('bin');
    });
    it('should include platform-arch in the path', () => {
      const dir = getBundledBinDir();
      expect(dir).toContain(process.platform + '-' + process.arch);
    });
  });
});
