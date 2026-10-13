/**
 * @jest-environment node
 */
// info contextCompressor 图片计价接入：image part 按像素维度计价（此前该分支读 url 字段不可达）
import type { ModelMessage } from 'ai';
import { estimateMessagesTokens } from '../contextCompressor';

// info 构造带 PNG 头（IHDR 尺寸）的最小 buffer
function pngBuffer(width: number, height: number): Buffer {
  const buffer = Buffer.alloc(32);
  buffer.writeUInt32BE(0x89504e47, 0);
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  return buffer;
}

// info 构造单条含图片的 user 消息（image 为字符串 data URL / 纯 base64）
function imageMessage(image: unknown): ModelMessage[] {
  return [
    {
      role: 'user',
      content: [{ type: 'image', image }],
    },
  ] as unknown as ModelMessage[];
}

describe('estimateMessagesTokens 图片计价接入', () => {
  it('data URL 图片按像素维度计价', () => {
    const url = `data:image/png;base64,${pngBuffer(1024, 1024).toString('base64')}`;
    // info role 1 token + 1024×1024 四平铺 (85+170×4)×1.2=918
    expect(estimateMessagesTokens(imageMessage(url))).toBe(1 + 918);
  });

  it('长边超限的 data URL 先缩放再计价', () => {
    const url = `data:image/png;base64,${pngBuffer(4096, 2048).toString('base64')}`;
    // info role 1 token + 缩放至 2048×1024 后八平铺 1734
    expect(estimateMessagesTokens(imageMessage(url))).toBe(1 + 1734);
  });

  it('纯 base64 图片按像素维度计价', () => {
    const base64 = pngBuffer(640, 480).toString('base64');
    // info role 1 token + 放大至 1024×768 后四平铺 918
    expect(estimateMessagesTokens(imageMessage(base64))).toBe(1 + 918);
  });

  it('二进制图片块不可解码尺寸时按满预算计价', () => {
    // info role 1 token + 满平铺预算 ceil((85+170×16)×1.2)=3366
    expect(estimateMessagesTokens(imageMessage(new Uint8Array([1, 2, 3])))).toBe(1 + 3366);
  });

  it('文本与图片混合消息分别计价', () => {
    const url = `data:image/png;base64,${pngBuffer(1024, 1024).toString('base64')}`;
    const messages = [
      {
        role: 'user',
        content: [
          { type: 'text', text: 'abcd' },
          { type: 'image', image: url },
        ],
      },
    ] as unknown as ModelMessage[];
    // info role 1 + 文本 2 + 图片 918
    expect(estimateMessagesTokens(messages)).toBe(1 + 2 + 918);
  });

  it('无图片消息不计图片 token', () => {
    const messages = [{ role: 'user', content: 'abcd' }] as unknown as ModelMessage[];
    // info role 1 + 文本 2
    expect(estimateMessagesTokens(messages)).toBe(3);
  });
});
