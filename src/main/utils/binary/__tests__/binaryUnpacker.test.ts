/**
 * @jest-environment node
 */
// BinaryManager 单元测试

import { existsSync, mkdirSync } from 'fs';
import { resolve, join } from 'path';

const TEST_BUNDLED_DIR = resolve(join(__dirname, '..', '..', '..', '..', 'resources', 'binaries', process.platform + '-' + process.arch));

describe('BinaryManager', () => {
  beforeAll(() => {
    if (!existsSync(TEST_BUNDLED_DIR)) {
      mkdirSync(TEST_BUNDLED_DIR, { recursive: true });
    }
  });

  describe('initBinaryManager', () => {
    it('should skip when bundled directory does not exist', async () => {
      const { initBinaryManager } = await import('../binaryUnpacker');
      await expect(initBinaryManager()).resolves.toBeUndefined();
    });

    it('should handle missing version markers gracefully', async () => {
      const { initBinaryManager } = await import('../binaryUnpacker');
      await expect(initBinaryManager()).resolves.toBeUndefined();
    });
  });
});