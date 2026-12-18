/**
 * imagePreprocessCore 预算接线单测
 *
 * 锁定「更严者胜」语义：外部预算更严时按预算收紧；预算更宽或未传时
 * 走全局 1MiB 上限（2000px 长边与六轮降质机制不回退）。
 */
import sharp from 'sharp';
import {
  preprocessImageForSend,
  resolvePreprocessTargetBytes,
} from '../imagePreprocessCore';

/** 生成高熵噪声 PNG（压缩率极低，保证原始字节超预算触发降质链路） */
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

describe('preprocessImageForSend 预算接线', () => {
  it('预算更严时按预算收：外部预算 500KB 时输出不超过 500KB', async () => {
    const raw = await noisePng(1400, 1400);
    expect(raw.length).toBeGreaterThan(500_000);
    const result = await preprocessImageForSend(raw, { imageTargetBytes: 500_000 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.buffer.length).toBeLessThanOrEqual(500_000);
    expect(result.width).toBeLessThanOrEqual(2000);
    expect(result.height).toBeLessThanOrEqual(2000);
  });

  it('预算更宽时按全局 1MiB 上限处理：8MB 预算结果与缺省调用逐字节一致', async () => {
    const raw = await noisePng(1200, 1200);
    const withWideBudget = await preprocessImageForSend(raw, { imageTargetBytes: 8 * 1024 * 1024 });
    const withDefault = await preprocessImageForSend(raw);
    expect(withWideBudget.ok).toBe(true);
    expect(withDefault.ok).toBe(true);
    if (!withWideBudget.ok || !withDefault.ok) return;
    expect(withWideBudget.buffer.equals(withDefault.buffer)).toBe(true);
    expect(withWideBudget.mimeType).toBe(withDefault.mimeType);
    expect(withDefault.buffer.length).toBeLessThanOrEqual(1024 * 1024);
  });

  it('未传预算时按全局 1MiB 上限：输出不超过 1MiB 且六轮降质路径可用', async () => {
    const raw = await noisePng(1600, 1600);
    const result = await preprocessImageForSend(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.buffer.length).toBeLessThanOrEqual(1024 * 1024);
    expect(result.reencoded).toBe(true);
  });

  it('超长边图片缩放到 2000px 上限内', async () => {
    const raw = await noisePng(2600, 1200);
    const result = await preprocessImageForSend(raw, { imageTargetBytes: 500_000 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Math.max(result.width, result.height)).toBeLessThanOrEqual(2000);
    expect(result.width).toBeGreaterThan(result.height);
  });

  it('非法预算入参回退全局值：负数与非法值不收紧也不放宽', async () => {
    const raw = await noisePng(1200, 1200);
    const withInvalid = await preprocessImageForSend(raw, { imageTargetBytes: -1 });
    const withDefault = await preprocessImageForSend(raw);
    if (!withInvalid.ok || !withDefault.ok) throw new Error('expected ok');
    expect(withInvalid.buffer.equals(withDefault.buffer)).toBe(true);
  });

  it('默认全局 1MiB 上限收紧目标体积，provider 专属预算仅在更严时胜出', () => {
    const factory = {
      vendorId: 'factory-droid',
      apiProtocol: 'openai-completions',
      baseUrl: 'https://api.factory.ai/v1',
    };
    expect(resolvePreprocessTargetBytes(undefined, factory)).toBe(1024 * 1024);
    expect(
      resolvePreprocessTargetBytes(undefined, {
        ...factory,
        baseUrl: 'https://proxy.example/v1',
      }),
    ).toBe(1024 * 1024);
    expect(
      resolvePreprocessTargetBytes(undefined, { vendorId: 'unknown' }),
    ).toBe(1024 * 1024);
    // info 更严的显式预算与自定义网关预算胜出；更宽的显式预算仍受全局上限约束
    expect(resolvePreprocessTargetBytes(500_000, factory)).toBe(500_000);
    expect(resolvePreprocessTargetBytes(8 * 1024 * 1024, factory)).toBe(1024 * 1024);
    expect(
      resolvePreprocessTargetBytes(undefined, {
        vendorId: 'custom',
        apiProtocol: 'openai-completions',
        baseUrl: 'https://gateway.example.com/v1',
      }),
    ).toBe(786_432);
  });

  it('RGBA 全不透明截图按不透明走 JPEG（不再因 alpha 通道强制 PNG）', async () => {
    const raw = await sharp({
      create: {
        width: 1480,
        height: 992,
        channels: 3,
        background: { r: 128, g: 128, b: 128 },
        noise: { type: 'gaussian', mean: 128, sigma: 30 },
      },
    })
      .ensureAlpha(1)
      .png()
      .toBuffer();
    expect(raw.length).toBeGreaterThan(786_432);
    const meta = await sharp(raw).metadata();
    expect(meta.hasAlpha).toBe(true);
    const result = await preprocessImageForSend(raw, {
      providerIdentity: {
        vendorId: 'custom',
        apiProtocol: 'openai-completions',
        baseUrl: 'https://gateway.example.com/v1',
      },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.mimeType).toBe('image/jpeg');
    expect(result.buffer.length).toBeLessThanOrEqual(786_432);
  });

  it('真实透明像素图片走 WebP 保留 alpha 通道', async () => {
    const raw = await sharp({
      create: {
        width: 320,
        height: 240,
        channels: 4,
        background: { r: 255, g: 0, b: 0, alpha: 0.4 },
      },
    })
      .png()
      .toBuffer();
    const result = await preprocessImageForSend(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.mimeType).toBe('image/webp');
    const outMeta = await sharp(result.buffer).metadata();
    expect(outMeta.hasAlpha).toBe(true);
  });

  it('GIF 直通不重编码，超预算显式报 too_large_after_downscale', async () => {
    const gif = await sharp({
      create: { width: 16, height: 16, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0.5 } },
    })
      .gif()
      .toBuffer();
    const passthrough = await preprocessImageForSend(gif);
    expect(passthrough).toMatchObject({
      ok: true,
      mimeType: 'image/gif',
      reencoded: false,
      width: 16,
      height: 16,
    });
    if (passthrough.ok) {
      expect(passthrough.buffer.equals(gif)).toBe(true);
    }
    const over = await preprocessImageForSend(gif, { imageTargetBytes: 8 });
    expect(over).toMatchObject({ ok: false, kind: 'too_large_after_downscale' });
  });

  it('provider 身份预算与等值显式预算输出逐字节一致', async () => {
    const raw = await noisePng(1400, 1400);
    const viaIdentity = await preprocessImageForSend(raw, {
      providerIdentity: {
        vendorId: 'factory-droid',
        apiProtocol: 'openai-completions',
        baseUrl: 'https://api.factory.ai/v1',
      },
    });
    const viaExplicit = await preprocessImageForSend(raw, {
      imageTargetBytes: 1024 * 1024,
    });
    if (!viaIdentity.ok || !viaExplicit.ok) throw new Error('expected ok');
    expect(viaIdentity.buffer.equals(viaExplicit.buffer)).toBe(true);
  });
});
