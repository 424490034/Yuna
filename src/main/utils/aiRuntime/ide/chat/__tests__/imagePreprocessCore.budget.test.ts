/**
 * imagePreprocessCore 预算接线单测
 *
 * 锁定「更严者胜」语义：外部预算更严时按预算收紧；预算更宽或未传时
 * 走既有全局 4MB 行为（2048px 长边与六轮降质机制不回退）。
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
    expect(result.width).toBeLessThanOrEqual(2048);
    expect(result.height).toBeLessThanOrEqual(2048);
  });

  it('预算更宽时走既有全局行为：8MB 预算结果与缺省调用逐字节一致', async () => {
    const raw = await noisePng(1200, 1200);
    const withWideBudget = await preprocessImageForSend(raw, { imageTargetBytes: 8 * 1024 * 1024 });
    const withDefault = await preprocessImageForSend(raw);
    expect(withWideBudget.ok).toBe(true);
    expect(withDefault.ok).toBe(true);
    if (!withWideBudget.ok || !withDefault.ok) return;
    expect(withWideBudget.buffer.equals(withDefault.buffer)).toBe(true);
    expect(withWideBudget.mimeType).toBe(withDefault.mimeType);
    expect(withDefault.buffer.length).toBeLessThanOrEqual(4 * 1024 * 1024);
  });

  it('未传预算时保持既有全局行为：输出不超过 4MB 且六轮降质路径可用', async () => {
    const raw = await noisePng(1600, 1600);
    const result = await preprocessImageForSend(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.buffer.length).toBeLessThanOrEqual(4 * 1024 * 1024);
    expect(result.reencoded).toBe(true);
  });

  it('非法预算入参回退全局值：负数与非法值不收紧也不放宽', async () => {
    const raw = await noisePng(1200, 1200);
    const withInvalid = await preprocessImageForSend(raw, { imageTargetBytes: -1 });
    const withDefault = await preprocessImageForSend(raw);
    if (!withInvalid.ok || !withDefault.ok) throw new Error('expected ok');
    expect(withInvalid.buffer.equals(withDefault.buffer)).toBe(true);
  });

  it('已知 provider 预算收紧目标体积，未知/非自有宿主回退全局', () => {
    const factory = {
      vendorId: 'factory-droid',
      apiProtocol: 'openai-completions',
      baseUrl: 'https://api.factory.ai/v1',
    };
    expect(resolvePreprocessTargetBytes(undefined, factory)).toBe(3_500_000);
    expect(
      resolvePreprocessTargetBytes(undefined, {
        ...factory,
        baseUrl: 'https://proxy.example/v1',
      }),
    ).toBe(4 * 1024 * 1024);
    expect(
      resolvePreprocessTargetBytes(undefined, { vendorId: 'unknown' }),
    ).toBe(4 * 1024 * 1024);
    // info 更严的显式预算胜出；更宽的显式预算仍受 provider 预算约束
    expect(resolvePreprocessTargetBytes(500_000, factory)).toBe(500_000);
    expect(resolvePreprocessTargetBytes(8 * 1024 * 1024, factory)).toBe(3_500_000);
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
      imageTargetBytes: 3_500_000,
    });
    if (!viaIdentity.ok || !viaExplicit.ok) throw new Error('expected ok');
    expect(viaIdentity.buffer.equals(viaExplicit.buffer)).toBe(true);
  });
});
