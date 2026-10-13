/**
 * @jest-environment node
 */
// info imageTokensCore 单元测试：维度估算、未知尺寸满预算、头部尺寸解析
import {
  base64ImageSize,
  dataUrlImageSize,
  estimateImageTokens,
} from '../imageTokensCore';

// info 构造带 PNG 头（IHDR 尺寸）的最小 buffer
function pngBuffer(width: number, height: number): Buffer {
  const buffer = Buffer.alloc(32);
  buffer.writeUInt32BE(0x89504e47, 0);
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  return buffer;
}

// info 构造带 GIF 头（逻辑屏幕尺寸）的最小 buffer
function gifBuffer(width: number, height: number): Buffer {
  const buffer = Buffer.alloc(10);
  buffer.write('GIF89a', 0, 'ascii');
  buffer.writeUInt16LE(width, 6);
  buffer.writeUInt16LE(height, 8);
  return buffer;
}

describe('estimateImageTokens', () => {
  it('low 档返回固定 token', () => {
    expect(estimateImageTokens({ width: 8000, height: 8000 }, 'low')).toBe(85);
  });

  it('1024×1024 计 4 个平铺', () => {
    expect(estimateImageTokens({ width: 1024, height: 1024 })).toBe(918);
  });

  it('长边超限时先缩放到 maxSide', () => {
    expect(estimateImageTokens({ width: 4096, height: 2048 })).toBe(1734);
  });

  it('未知尺寸按满平铺预算计', () => {
    const full = Math.ceil((85 + 170 * 16) * 1.2);
    expect(estimateImageTokens(null)).toBe(full);
    expect(estimateImageTokens({ width: 0, height: 0 })).toBe(full);
  });
});

describe('base64ImageSize', () => {
  it('解析 PNG 头尺寸', () => {
    expect(base64ImageSize(pngBuffer(640, 480).toString('base64'))).toEqual({ width: 640, height: 480 });
  });

  it('解析 GIF 头尺寸', () => {
    expect(base64ImageSize(gifBuffer(320, 240).toString('base64'))).toEqual({ width: 320, height: 240 });
  });

  it('不可识别数据返回 null', () => {
    expect(base64ImageSize('')).toBeNull();
    expect(base64ImageSize(Buffer.from('plain text').toString('base64'))).toBeNull();
  });
});

describe('dataUrlImageSize', () => {
  it('data URL 解析尺寸', () => {
    const url = `data:image/png;base64,${pngBuffer(640, 480).toString('base64')}`;
    expect(dataUrlImageSize(url)).toEqual({ width: 640, height: 480 });
  });

  it('非 data URL 返回 null', () => {
    expect(dataUrlImageSize('https://example.com/a.png')).toBeNull();
  });
});
