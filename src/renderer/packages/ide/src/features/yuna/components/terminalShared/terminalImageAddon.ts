import { ImageAddon } from '@xterm/addon-image';

/**
 * 终端图片附件 addon：为 SIXEL / iTerm 内联图片提供渲染能力，
 * 通过存储与像素上限约束缓存，避免隐藏面板长期驻留导致内存膨胀。
 */

/** 图片存储上限（MB）：FIFO 淘汰旧图，覆盖多标签长期驻留场景 */
export const TERMINAL_IMAGE_STORAGE_LIMIT_MB = 32;

/** 单张图片最大像素数（4096 x 4096）：超限图片直接丢弃，防止解码超大图 */
export const TERMINAL_IMAGE_PIXEL_LIMIT = 4096 * 4096;

/** 创建带存储上限的终端图片 addon（随终端实例销毁统一释放） */
export function createTerminalImageAddon(): ImageAddon {
  return new ImageAddon({
    storageLimit: TERMINAL_IMAGE_STORAGE_LIMIT_MB,
    pixelLimit: TERMINAL_IMAGE_PIXEL_LIMIT,
  });
}
