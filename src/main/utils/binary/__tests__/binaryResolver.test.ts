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
