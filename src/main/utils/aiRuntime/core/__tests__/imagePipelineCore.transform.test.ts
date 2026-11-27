/**
 * imagePipelineCore 变换契约单测：元数据保留、二次压缩拒绝、WebP 回退、
 * 透明通道与失败回退。
 *
 * @jest-environment node
 */

import sharp from 'sharp';
import { resizeImagePipeline } from '../imagePipelineCore';

/** 生成高熵噪声 JPEG（体积大，触发降质阶梯） */
async function noiseJpeg(width: number, height: number): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 128, g: 128, b: 128 },
      noise: { type: 'gaussian', mean: 128, sigma: 30 },
    },
  })
    .jpeg({ quality: 90 })
    .toBuffer();
}

/** 生成高熵噪声 PNG（压缩率低，保证超预算触发重编码） */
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

describe('resizeImagePipeline 变换契约', () => {
  it('有损图体积在预算内时原样返回（拒绝二次压缩）', async () => {
    const raw = await noiseJpeg(800, 800);
    const budget = raw.length + 1024;
    expect(raw.length).toBeGreaterThan(budget / 4);
    const result = await resizeImagePipeline(raw, { maxBytes: budget });
    expect(result.wasResized).toBe(false);
    expect(result.buffer.equals(raw)).toBe(true);
    expect(result.decodeVerified).toBe(true);
  });

  it('重编码保留 EXIF 元数据', async () => {
    const raw = await sharp({
      create: {
        width: 2000,
        height: 1200,
        channels: 3,
        background: { r: 128, g: 128, b: 128 },
        noise: { type: 'gaussian', mean: 128, sigma: 24 },
      },
    })
      .withExif({ IFD0: { ImageDescription: 'metadata-keep' } })
      .jpeg({ quality: 92 })
      .toBuffer();
    const inputMeta = await sharp(raw).metadata();
    expect(inputMeta.exif).toBeDefined();

    const result = await resizeImagePipeline(raw, {
      maxWidth: 800,
      maxHeight: 800,
      excludeWebP: true,
    });
    expect(result.wasResized).toBe(true);
    expect(result.decodeVerified).toBe(true);
    expect(result.mimeType).toBe('image/jpeg');
    const outputMeta = await sharp(result.buffer).metadata();
    expect(outputMeta.exif).toBeDefined();
  });

  it('WebP 编码器不可用时回退原格式并提示', async () => {
    const raw = await noisePng(900, 700);
    const result = await resizeImagePipeline(
      raw,
      { maxBytes: 50 * 1024 },
      { webpFormat: { output: { buffer: false, file: false, stream: false } } },
    );
    expect(result.mimeType).not.toBe('image/webp');
    expect(result.webpFallback).toBe('unsupported');
    expect(result.notice).toContain('未启用 WebP');
    expect(result.decodeVerified).toBe(true);
  });

  it('透明图重编码保留 alpha 通道且不转 JPEG', async () => {
    const raw = await sharp({
      create: {
        width: 2000,
        height: 1200,
        channels: 4,
        background: { r: 20, g: 200, b: 120, alpha: 0.35 },
      },
    })
      .png()
      .toBuffer();
    const result = await resizeImagePipeline(raw, { maxBytes: 300 * 1024 });
    expect(result.wasResized).toBe(true);
    expect(['image/png', 'image/webp']).toContain(result.mimeType);
    const outputMeta = await sharp(result.buffer).metadata();
    expect(outputMeta.hasAlpha).toBe(true);
  });

  it('输出解码探针失败时回退原图', async () => {
    const raw = await noisePng(900, 700);
    const result = await resizeImagePipeline(
      raw,
      { maxBytes: 50 * 1024 },
      { isDecodable: async () => false },
    );
    expect(result.wasResized).toBe(false);
    expect(result.buffer.equals(raw)).toBe(true);
    expect(result.decodeVerified).toBe(false);
    expect(result.notice).toContain('解码校验失败');
  });

  it('输入不可解码时保留原图交付并标记 decodeFailed', async () => {
    const broken = Buffer.from('not-an-image-payload-0123456789');
    const result = await resizeImagePipeline(broken);
    expect(result.decodeFailed).toBe(true);
    expect(result.wasResized).toBe(false);
    expect(result.buffer.equals(broken)).toBe(true);
    expect(result.decodeVerified).toBe(false);
  });
});
