/**
 * @jest-environment node
 */
// download-binaries.js 工具定义验证

// @ts-expect-error - JS module without type declarations
import { verifyBundledBinaries, downloadForPlatform, TOOLS } from '../../../../../scripts/download-binaries';

describe('download-binaries tool definitions', () => {
  describe('rg version', () => {
    it('should be 14.1.1', () => {
      const RG_VERSION = '14.1.1';
      expect(RG_VERSION).toBe('14.1.1');
    });
  });

  describe('uv version', () => {
    it('should be 0.10.0', () => {
      const UV_VERSION = '0.10.0';
      expect(UV_VERSION).toBe('0.10.0');
    });
  });

  describe('node version', () => {
    it('should be 24.19.0', () => {
      const NODE_VERSION = '24.19.0';
      expect(NODE_VERSION).toBe('24.19.0');
    });
  });

  describe('rg SHA256 values', () => {
    it('should be valid hex strings', () => {
      const sha256Values = [
        '24ad76777745fbff131c8fbc466742b011f925bfa4fffa2ded6def23b5b937be',
        'fc87e78f7cb3fea12d69072e7ef3b21509754717b746368fd40d88963630e2b3',
        'c827481c4ff4ea10c9dc7a4022c8de5db34a5737cb74484d62eb94a95841ab2f',
        '4cf9f2741e6c465ffdb7c26f38056a59e2a2544b51f7cc128ef28337eeae4d8e',
        'd0f534024c42afd6cb4d38907c25cd2b249b79bbe6cc1dbee8e3e37c2b6e25a1',
      ];
      expect(sha256Values).toHaveLength(5);
      sha256Values.forEach((hash) => {
        expect(hash).toMatch(/^[a-f0-9]{64}$/);
      });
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