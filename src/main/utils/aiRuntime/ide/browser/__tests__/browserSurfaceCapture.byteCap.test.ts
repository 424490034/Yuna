/**
 * @jest-environment node
 */
// info 浏览器截图字节预算测试：超限回落 JPEG 缩略图、保留比例与坐标帧

import sharp from 'sharp';
import {
  BROWSER_SCREENSHOT_MAX_BYTES,
  prepareBrowserScreenshot,
} from '../browserSurfaceCapture';

/**
 * 生成确定性噪声原始像素
 * @param pixels 像素数
 */
function makeNoisePixels(pixels: number): Buffer {
  const buffer = Buffer.alloc(pixels * 3);
  let seed = 0x12345678;
  for (let i = 0; i < buffer.length; i += 1) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    seed >>>= 0;
    buffer[i] = (seed >>> 24) & 0xff;
  }
  return buffer;
}

/**
 * 生成噪声 PNG（高熵，便于触发字节上限）
 * @param width 宽
 * @param height 高
 */
async function makeNoisePng(width: number, height: number): Promise<Buffer> {
  return await sharp(makeNoisePixels(width * height), {
    raw: { width, height, channels: 3 },
  })
    .png()
    .toBuffer();
}

describe('prepareBrowserScreenshot 字节上限', () => {
  it('超过字节上限时回落为 JPEG 缩略图并保持视口帧', async () => {
    const source = await makeNoisePng(640, 360);
    const result = await prepareBrowserScreenshot({
      bytes: source,
      area: 'viewport',
      maxBytes: 30_000,
    });
    expect(result.byteCapApplied).toBe(true);
    expect(result.thumbnail).toBe(true);
    expect(result.format).toBe('jpeg');
    expect(result.buffer.length).toBeLessThanOrEqual(30_000);
    expect(result.width).toBeLessThan(640);
    expect(result.frame?.viewport).toEqual({ width: 640, height: 360 });
    expect(result.frame?.width).toBe(result.width);
    expect(result.frame?.height).toBe(result.height);
    expect(result.note).toContain('rescaled');
    const meta = await sharp(result.buffer).metadata();
    expect(meta.format).toBe('jpeg');
    expect(meta.width).toBe(result.width);
    expect(meta.height).toBe(result.height);
  });

  it('未超字节上限时保留原始字节与 PNG 格式', async () => {
    const source = await sharp({
      create: { width: 800, height: 600, channels: 3, background: { r: 10, g: 20, b: 30 } },
    })
      .png()
      .toBuffer();
    expect(source.length).toBeLessThan(BROWSER_SCREENSHOT_MAX_BYTES);
    const result = await prepareBrowserScreenshot({ bytes: source, area: 'viewport' });
    expect(result.byteCapApplied).toBe(false);
    expect(result.thumbnail).toBe(false);
    expect(result.format).toBe('png');
    expect(result.buffer).toBe(source);
    expect(result.frame).toBeUndefined();
  });

  it('全页截图回落缩略图时只给比例注记，不产生视口帧', async () => {
    const source = await makeNoisePng(900, 400);
    const result = await prepareBrowserScreenshot({
      bytes: source,
      area: 'page',
      maxBytes: 20_000,
    });
    expect(result.thumbnail).toBe(true);
    expect(result.format).toBe('jpeg');
    expect(result.buffer.length).toBeLessThanOrEqual(20_000);
    expect(result.frame).toBeUndefined();
    expect(result.note).toContain('Multiply image coordinates by');
  });
});
