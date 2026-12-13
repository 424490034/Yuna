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

/** 扩展运行时消息发送能力的结构化视图 */
interface ChromeRuntimeLike {
  sendMessage?: (message: unknown) => Promise<unknown>;
}

/** 扩展全局 chrome 对象的结构化视图 */
interface ChromeLike {
  runtime?: ChromeRuntimeLike;
}

/** RGBA 数据转 base64（分块避免调用栈溢出） */
function rgbaToBase64(data: Uint8ClampedArray): string {
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < data.length; index += chunk) {
    binary += String.fromCharCode.apply(null, Array.from(data.subarray(index, index + chunk)));
  }
  return btoa(binary);
}

/** base64 转字节数组 */
function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    out[index] = binary.charCodeAt(index);
  }
  return out;
}

/**
 * 通过扩展离屏文档编码 GIF，避免占用面板主线程
 * @param frames 帧序列
 * @returns GIF 字节；不可用或失败时返回 null（由调用方回落本地编码）
 */
export async function encodeGifOffscreen(frames: GifFrame[]): Promise<Uint8Array | null> {
  const runtime = (globalThis as { chrome?: ChromeLike }).chrome?.runtime;
  if (!runtime || typeof runtime.sendMessage !== 'function' || frames.length === 0) {
    return null;
  }
  try {
    const payload = frames.map((frame) => ({
      data: rgbaToBase64(frame.data),
      width: frame.width,
      height: frame.height,
      delayMs: frame.delayMs,
    }));
    const response = (await runtime.sendMessage({ yuna: 'panel-encode-gif', frames: payload })) as
      | { ok?: boolean; base64?: string }
      | undefined;
    if (!response || response.ok !== true || typeof response.base64 !== 'string') {
      return null;
    }
    return base64ToBytes(response.base64);
  } catch {
    return null;
  }
}
