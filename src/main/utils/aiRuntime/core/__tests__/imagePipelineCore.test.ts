/**
 * imagePipelineCore 测试 — 统一图片管线（A12）
 *
 * 判据（蓝本 image-resize.ts / image-loading.ts 行为断言）：
 * - 五常量口径：500KB 目标 / minDimension 200 / 1568px 上限 / jpeg 80 起始；
 * - 质量阶梯 [70,60,50,40] × 尺寸阶梯 [1.0,0.75,0.5,0.35,0.25] 双维收敛；
 * - decodeFailed 尽力交付：损坏图保留原图原样返回，不静默丢弃；
 * - excludeWebP：WebP 源重编码为非 WebP；不可解码 WebP 显式报错；
 * - 不支持类型显式占位：WebP 占位文案逐字等价；
 * - 头部尺寸解析（PNG/JPEG 不解码取尺寸）与缩放坐标提示。
 */
import sharp from 'sharp';

import {
  DEFAULT_JPEG_QUALITY,
  DEFAULT_MAX_BYTES,
  DEFAULT_MAX_HEIGHT,
  DEFAULT_MAX_WIDTH,
  DEFAULT_MIN_DIMENSION,
  IMAGE_QUALITY_STEPS,
  IMAGE_SCALE_STEPS,
  WEBP_OMISSION_TEXT,
  createWebpOmissionText,
  formatDimensionNote,
  isWebPBuffer,
  readImageHeaderDimensions,
  resizeImagePipeline,
} from '../imagePipelineCore';

/** 生成高熵噪声 PNG（压缩率极低，保证触发降质阶梯） */
async function noisePng(width: number, height: number): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 128, g: 128, b: 128 },
      noise: { type: 'gaussian', mean: 128, sigma: 30 },
    },
  })
    .png()
    .toBuffer();
}

/** 生成纯色 PNG（体积极小，用于快路径断言） */
async function flatPng(width: number, height: number): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 200, g: 100, b: 50 },
    },
  })
    .png()
    .toBuffer();
}

describe('图片管线常量（蓝本口径）', () => {
  it('五常量：500KB 目标 / minDimension 200 / 1568px / jpeg 80 / 双阶梯', () => {
    expect(DEFAULT_MAX_BYTES).toBe(500 * 1024);
    expect(DEFAULT_MIN_DIMENSION).toBe(200);
    expect(DEFAULT_MAX_WIDTH).toBe(1568);
    expect(DEFAULT_MAX_HEIGHT).toBe(1568);
    expect(DEFAULT_JPEG_QUALITY).toBe(80);
    expect(IMAGE_QUALITY_STEPS).toEqual([70, 60, 50, 40]);
    expect(IMAGE_SCALE_STEPS).toEqual([1.0, 0.75, 0.5, 0.35, 0.25]);
  });

  it('WebP 占位文案逐字等价（不支持类型显式占位而非凭空消失）', () => {
    expect(WEBP_OMISSION_TEXT).toBe('[image omitted: WebP could not be decoded for this model]');
    expect(createWebpOmissionText()).toBe(WEBP_OMISSION_TEXT);
  });
});

describe('readImageHeaderDimensions 头部尺寸解析', () => {
  it('PNG/JPEG 头解析尺寸，非图片字节返回 null', async () => {
    const png = await flatPng(64, 48);
    expect(readImageHeaderDimensions(png)).toEqual({ width: 64, height: 48, mimeType: 'image/png' });

    const jpeg = await sharp({
      create: { width: 80, height: 60, channels: 3, background: { r: 1, g: 2, b: 3 } },
    })
      .jpeg()
      .toBuffer();
    const jpegDims = readImageHeaderDimensions(jpeg);
    expect(jpegDims?.mimeType).toBe('image/jpeg');
    expect(jpegDims?.width).toBe(80);
    expect(jpegDims?.height).toBe(60);

    expect(readImageHeaderDimensions(Buffer.from('not an image payload'))).toBeUndefined();
  });
});

describe('isWebPBuffer', () => {
  it('RIFF/WEBP 魔数判定', async () => {
    const webp = await sharp({
      create: { width: 32, height: 32, channels: 3, background: { r: 9, g: 9, b: 9 } },
    })
      .webp()
      .toBuffer();
    expect(isWebPBuffer(webp)).toBe(true);
    expect(isWebPBuffer(await flatPng(32, 32))).toBe(false);
    expect(isWebPBuffer(Buffer.from('RIFF'))).toBe(false);
  });
});

describe('resizeImagePipeline 压缩管线', () => {
  it('快路径：已达标小图原样返回不重编码', async () => {
    const raw = await flatPng(400, 300);
    const result = await resizeImagePipeline(raw);
    expect(result.wasResized).toBe(false);
    expect(result.decodeFailed).toBeUndefined();
    expect(result.buffer.equals(raw)).toBe(true);
    expect(result.mimeType).toBe('image/png');
    expect(result.width).toBe(400);
    expect(result.height).toBe(300);
  });

  it('大图收敛：输出不超过 500KB 目标且长边不超过 1568', async () => {
    const raw = await noisePng(1800, 1400);
    const result = await resizeImagePipeline(raw);
    expect(result.wasResized).toBe(true);
    expect(result.buffer.length).toBeLessThanOrEqual(DEFAULT_MAX_BYTES);
    expect(Math.max(result.width, result.height)).toBeLessThanOrEqual(DEFAULT_MAX_WIDTH);
    expect(['image/jpeg', 'image/png', 'image/webp']).toContain(result.mimeType);
  });

  it('质量×尺寸阶梯：紧预算下尺寸阶梯参与收敛（尺寸缩小）', async () => {
    const raw = await noisePng(900, 700);
    const result = await resizeImagePipeline(raw, { maxBytes: 6 * 1024 });
    expect(result.width).toBeLessThan(900);
    expect(result.buffer.length).toBeLessThan(raw.length);
    expect(result.wasResized).toBe(true);
  }, 30_000);

  it('minDimension 防退化：1x1 退化图被放大到短边 ≥200（防 provider 400）', async () => {
    const tiny = await sharp({
      create: { width: 1, height: 1, channels: 3, background: { r: 10, g: 20, b: 30 } },
    })
      .png()
      .toBuffer();
    const result = await resizeImagePipeline(tiny);
    expect(result.wasResized).toBe(true);
    expect(result.width).toBeGreaterThanOrEqual(200);
    expect(result.height).toBeGreaterThanOrEqual(200);
  });

  it('decodeFailed 尽力交付：损坏图保留原图原样返回不静默丢弃', async () => {
    const bad = Buffer.from('not-an-image-payload-0123456789-abcdefgh');
    const result = await resizeImagePipeline(bad);
    expect(result.decodeFailed).toBe(true);
    expect(result.wasResized).toBe(false);
    expect(result.buffer.equals(bad)).toBe(true);
    expect(result.mimeType).toBe('application/octet-stream');
  });

  it('decodeFailed 时回退调用方 MIME 提示与头部尺寸', async () => {
    // info PNG 魔数后接损坏载荷：头部可解析尺寸但解码失败
    const header = Buffer.alloc(24, 0);
    header[0] = 0x89;
    header.set([0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 1);
    header.writeUInt32BE(13, 8);
    header.set([0x49, 0x48, 0x44, 0x52], 12);
    header.writeUInt32BE(320, 16);
    header.writeUInt32BE(240, 20);
    const broken = Buffer.concat([header, Buffer.from('corrupted-payload')]);
    const result = await resizeImagePipeline(broken, { sourceMimeType: 'image/png' });
    expect(result.decodeFailed).toBe(true);
    expect(result.mimeType).toBe('image/png');
    expect(result.originalWidth).toBe(320);
    expect(result.originalHeight).toBe(240);
    expect(result.buffer.equals(broken)).toBe(true);
  });

  it('excludeWebP：WebP 源被重编码为非 WebP 输出（快路径被跳过）', async () => {
    const webp = await sharp({
      create: { width: 600, height: 400, channels: 3, background: { r: 50, g: 60, b: 70 } },
    })
      .webp()
      .toBuffer();
    expect(isWebPBuffer(webp)).toBe(true);
    const result = await resizeImagePipeline(webp, { excludeWebP: true });
    expect(result.mimeType).not.toBe('image/webp');
    expect(result.wasResized).toBe(true);
  });

  it('excludeWebP 下不可解码 WebP 显式报错（静默回传原字节违反契约）', async () => {
    const fake = Buffer.concat([Buffer.from('RIFF0000WEBP'), Buffer.from('junk-payload')]);
    await expect(resizeImagePipeline(fake, { excludeWebP: true })).rejects.toThrow();
  });

  it('alpha 通道图不转 JPEG（透明信息保留）', async () => {
    const raw = await sharp({
      create: {
        width: 1200,
        height: 900,
        channels: 4,
        background: { r: 255, g: 0, b: 0, alpha: 0.5 },
      },
    })
      .png()
      .toBuffer();
    const result = await resizeImagePipeline(raw, { excludeWebP: true });
    expect(result.mimeType).toBe('image/png');
    expect(result.buffer.length).toBeLessThanOrEqual(DEFAULT_MAX_BYTES);
  });
});

describe('formatDimensionNote 缩放坐标提示', () => {
  it('尺寸变化时输出坐标映射提示', () => {
    const note = formatDimensionNote({
      wasResized: true,
      originalWidth: 800,
      originalHeight: 600,
      width: 400,
      height: 300,
    });
    expect(note).toBe(
      '[Image: original 800x600, displayed at 400x300. Multiply coordinates by 2.00 to map to original image.]',
    );
  });

  it('未缩放或尺寸缺失时返回 undefined', () => {
    expect(
      formatDimensionNote({
        wasResized: false,
        originalWidth: 800,
        originalHeight: 600,
        width: 800,
        height: 600,
      }),
    ).toBeUndefined();
    expect(
      formatDimensionNote({
        wasResized: true,
        originalWidth: 0,
        originalHeight: 0,
        width: 0,
        height: 0,
      }),
    ).toBeUndefined();
  });
});
