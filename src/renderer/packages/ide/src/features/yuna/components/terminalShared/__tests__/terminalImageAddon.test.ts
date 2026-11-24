/**
 * 终端图片 addon 工厂测试：存储与像素上限写入构造参数。
 */
import { ImageAddon } from '@xterm/addon-image';
import {
  createTerminalImageAddon,
  TERMINAL_IMAGE_PIXEL_LIMIT,
  TERMINAL_IMAGE_STORAGE_LIMIT_MB,
} from '../terminalImageAddon';

jest.mock('@xterm/addon-image', () => ({
  ImageAddon: jest.fn().mockImplementation(() => ({ dispose: jest.fn() })),
}));

describe('createTerminalImageAddon', () => {
  it('以后端存储上限与单图像素上限创建图片 addon', () => {
    const addon = createTerminalImageAddon();
    expect(ImageAddon).toHaveBeenCalledWith({
      storageLimit: TERMINAL_IMAGE_STORAGE_LIMIT_MB,
      pixelLimit: TERMINAL_IMAGE_PIXEL_LIMIT,
    });
    expect(addon).toBeDefined();
  });

  it('上限常量为有界的正数', () => {
    expect(TERMINAL_IMAGE_STORAGE_LIMIT_MB).toBeGreaterThan(0);
    expect(TERMINAL_IMAGE_STORAGE_LIMIT_MB).toBeLessThanOrEqual(1000);
    expect(TERMINAL_IMAGE_PIXEL_LIMIT).toBe(4096 * 4096);
  });
});
