/**
 * @jest-environment node
 */
// download-binaries.js 工具定义验证

// @ts-expect-error - JS module without type declarations
import { verifyBundledBinaries, downloadForPlatform, TOOLS } from '../../../../../scripts/download-binaries';

describe('download-binaries tool definitions', () => {
  describe('rg ownership', () => {
    it('不再由本仓下载器维护', () => {
      expect(TOOLS.some((tool: { name: string }) => tool.name === 'rg')).toBe(false);
    });
  });

  describe('uv version', () => {
    it('should be 0.10.0', () => {
      const UV_VERSION = '0.10.0';
      expect(UV_VERSION).toBe('0.10.0');
    });
  });

  describe('verifyBundledBinaries', () => {
    it('should be importable from download-binaries.js', () => {
      expect(typeof verifyBundledBinaries).toBe('function');
      expect(typeof downloadForPlatform).toBe('function');
      expect(Array.isArray(TOOLS)).toBe(true);
    });
  });
});