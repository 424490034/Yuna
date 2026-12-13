// info GIF 导出：把若干帧 RGBA 编码为循环播放的 GIF 字节（基于 gifenc）
import { GIFEncoder, applyPalette, quantize } from 'gifenc';

/** 单帧数据 */
export interface GifFrame {
  /** RGBA 像素 */
  data: Uint8ClampedArray;
  /** 宽 */
  width: number;
  /** 高 */
  height: number;
  /** 帧间隔（毫秒） */
  delayMs: number;
}

/**
 * 编码帧序列为 GIF 字节
 * @param frames 帧序列
 * @returns GIF 字节；无帧返回空数组
 */
export function encodeGif(frames: GifFrame[]): Uint8Array {
  if (frames.length === 0) {
    return new Uint8Array(0);
  }
  const encoder = GIFEncoder();
  for (const frame of frames) {
    const palette = quantize(frame.data, 256);
    const index = applyPalette(frame.data, palette);
    encoder.writeFrame(index, frame.width, frame.height, {
      palette,
      delay: frame.delayMs,
      repeat: 0,
    });
  }
  encoder.finish();
  return encoder.bytes();
}
