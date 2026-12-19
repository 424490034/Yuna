/**
 * @jest-environment node
 */
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="../../../../../../../resources/browser-relay/panel-src/gifenc.d.ts" />
// info GIF 导出单测：编码输出 GIF89a 头与结束标记

import {
  encodeGif,
  type GifFrame,
} from '../../../../../../../resources/browser-relay/panel-src/gifExport';

/** 构造纯色帧 */
function solidFrame(rgb: [number, number, number]): GifFrame {
  const width = 2;
  const height = 2;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    data[i * 4] = rgb[0];
    data[i * 4 + 1] = rgb[1];
    data[i * 4 + 2] = rgb[2];
    data[i * 4 + 3] = 255;
  }
  return { data, width, height, delayMs: 400 };
}

describe('encodeGif', () => {
  it('空帧返回空数组', () => {
    expect(encodeGif([]).length).toBe(0);
  });

  it('编码出 GIF89a 头与结束标记', () => {
    const bytes = encodeGif([solidFrame([255, 0, 0]), solidFrame([0, 255, 0])]);
    const head = String.fromCharCode(...bytes.slice(0, 6));
    expect(head).toBe('GIF89a');
    expect(bytes[bytes.length - 1]).toBe(0x3b);
    expect(bytes.length).toBeGreaterThan(20);
  });
});
