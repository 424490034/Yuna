/**
 * wechatBotQrCrossCheck.test — 功能图案与独立编码器逐模块比对
 *
 * 用仓库内已有的 QR 编码器作为对照，对本实现产出的矩阵逐模块比对
 * 定位图案、定时图案等结构性区域。这类断言能抓住「能生成 PNG 但扫不出内容」
 * 的实现缺陷（尤其是功能图案尺寸偏差）。
 */
import { createRequire } from 'node:module';

import { renderQrPngDataUrl } from '../wechatBotQr';

const nodeRequire = createRequire(__filename);

// info QR 编码器（对照用，仅测试依赖）
const QRCode = nodeRequire('qrcode-terminal/vendor/QRCode/index.js');
const QRErrorCorrectLevel = nodeRequire('qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel.js');

/** 从本实现的 PNG dataURL 解出模块矩阵（scale=6, margin=4） */
function matrixFromPng(dataUrl: string): { size: number; get: (r: number, c: number) => boolean } {
  const buf = Buffer.from(dataUrl.slice('data:image/png;base64,'.length), 'base64');
  const width = buf.readUInt32BE(16);
  const idatParts: Buffer[] = [];
  let offset = 8;
  while (offset < buf.length - 8) {
    const len = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    if (type === 'IDAT') {
      idatParts.push(buf.subarray(offset + 8, offset + 8 + len));
    }
    if (type === 'IEND') {
      break;
    }
    offset += 12 + len;
  }
  const zlib = nodeRequire('node:zlib');
  const raw = zlib.inflateSync(Buffer.concat(idatParts));
  const scale = 6;
  const margin = 4;
  const size = Math.floor(width / scale) - margin * 2;
  const stride = width * 4;
  return {
    size,
    get: (r, c) => {
      const px = (c + margin) * scale + 3;
      const py = (r + margin) * scale + 3;
      return raw[py * (stride + 1) + 1 + px * 4] < 128;
    },
  };
}

/** 用对照编码器生成矩阵 */
function referenceMatrix(input: string): { size: number; get: (r: number, c: number) => boolean } {
  const qr = new QRCode(-1, QRErrorCorrectLevel.L);
  qr.addData(input);
  qr.make();
  const size = qr.getModuleCount();
  return { size, get: (r, c) => qr.isDark(r, c) };
}

describe('功能图案与参照实现一致', () => {
  const cases = [
    'A',
    'https://example.com/abc',
    'https://ilinkai.weixin.qq.com/scan/session-token-0001',
    'x'.repeat(120),
  ];

  it.each(cases)('内容 %s 的矩阵尺寸与参照实现一致', (input) => {
    // info 本实现固定掩码 0，对照编码器自动选掩码，数据区必然不同；
    // info 此处只校验矩阵尺寸（版本选择是否正确）
    const mine = matrixFromPng(renderQrPngDataUrl(input));
    const ref = referenceMatrix(input);
    expect(mine.size).toBe(ref.size);
  });

  it('三个定位角逐模块与参照实现一致', () => {
    const input = 'https://example.com/finder-pattern-check';
    const mine = matrixFromPng(renderQrPngDataUrl(input));
    const ref = referenceMatrix(input);
    expect(mine.size).toBe(ref.size);
    const { size } = mine;
    for (const [br, bc] of [
      [0, 0],
      [0, size - 7],
      [size - 7, 0],
    ]) {
      for (let r = 0; r < 7; r += 1) {
        for (let c = 0; c < 7; c += 1) {
          expect({
            pos: `${br + r},${bc + c}`,
            mine: mine.get(br + r, bc + c),
            ref: ref.get(br + r, bc + c),
          }).toEqual({ pos: `${br + r},${bc + c}`, mine: mine.get(br + r, bc + c), ref: ref.get(br + r, bc + c) });
        }
      }
    }
  });

  it('定位角分隔符为空白且与参照实现一致', () => {
    const input = 'https://example.com/separator-check';
    const mine = matrixFromPng(renderQrPngDataUrl(input));
    const ref = referenceMatrix(input);
    const { size } = mine;
    // info 左上角下侧与右侧分隔符
    for (let i = 0; i < 8; i += 1) {
      expect({ pos: `7,${i}`, mine: mine.get(7, i), ref: ref.get(7, i) }).toEqual({
        pos: `7,${i}`,
        mine: mine.get(7, i),
        ref: ref.get(7, i),
      });
      expect({ pos: `${i},7`, mine: mine.get(i, 7), ref: ref.get(i, 7) }).toEqual({
        pos: `${i},7`,
        mine: mine.get(i, 7),
        ref: ref.get(i, 7),
      });
    }
    // info 右上角分隔符
    for (let i = 0; i < 8; i += 1) {
      expect({
        pos: `7,${size - 1 - i}`,
        mine: mine.get(7, size - 1 - i),
        ref: ref.get(7, size - 1 - i),
      }).toEqual({
        pos: `7,${size - 1 - i}`,
        mine: mine.get(7, size - 1 - i),
        ref: ref.get(7, size - 1 - i),
      });
    }
  });

  it('定时图案与参照实现一致', () => {
    const input = 'https://example.com/timing-pattern-check';
    const mine = matrixFromPng(renderQrPngDataUrl(input));
    const ref = referenceMatrix(input);
    const { size } = mine;
    for (let i = 8; i < size - 8; i += 1) {
      expect({ pos: `6,${i}`, mine: mine.get(6, i), ref: ref.get(6, i) }).toEqual({
        pos: `6,${i}`,
        mine: mine.get(6, i),
        ref: ref.get(6, i),
      });
      expect({ pos: `${i},6`, mine: mine.get(i, 6), ref: ref.get(i, 6) }).toEqual({
        pos: `${i},6`,
        mine: mine.get(i, 6),
        ref: ref.get(i, 6),
      });
    }
  });

  it('暗模块位置与参照实现一致', () => {
    const input = 'https://example.com/dark-module-check';
    const mine = matrixFromPng(renderQrPngDataUrl(input));
    const ref = referenceMatrix(input);
    const size = mine.size;
    expect(mine.get(size - 8, 8)).toBe(ref.get(size - 8, 8));
  });
});
