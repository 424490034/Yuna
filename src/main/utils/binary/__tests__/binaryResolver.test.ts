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
    // NodeJS.Process 已声明必选 resourcesPath，需 Partial 化后 delete 才满足类型要求
    delete (process as Partial<NodeJS.Process> & { resourcesPath?: string })
      .resourcesPath;
    (existsSync as jest.Mock).mockImplementation(
      jest.requireActual('fs').existsSync,
    );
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
      // 模拟 <platform> 子目录不存在（win32 打包平铺到 binaries/ 根目录）
      (existsSync as jest.Mock).mockReturnValue(false);
      expect(getBundledBinariesDir()).toBe(
        resolve('C:/fake/resources/binaries'),
      );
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
