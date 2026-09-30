/**
 * wechatBotQrLayout.test — 功能图案占位范围测试
 *
 * 校验功能图案与格式信息占位判定符合 QR 标准。
 * 内容正确性由 wechatBotQrDecode.test.ts 的往返解码保证，
 * 本套件只关注结构性判定（尺寸、定位角、定时/校正/格式区边界）。
 */
import { createRequire } from 'node:module';

import { getTotalCodewords, isFunctionModule, isFormatModule } from '../wechatBotQr';

const nodeRequire = createRequire(__filename);
const QRCode = nodeRequire('qrcode-terminal/vendor/QRCode/index.js');
const QRErrorCorrectLevel = nodeRequire('qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel.js');

/** L 级各版本数据容量（字节），用于让对照编码器选到目标版本 */
const CAP_BYTES: Record<number, number> = { 1: 17, 2: 32, 3: 53, 4: 78, 5: 106, 6: 134, 7: 154 };

/** 统计某版本的空闲（数据可用）模块数 */
function countFreeModules(version: number): number {
  const size = version * 4 + 17;
  let free = 0;
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (!isFunctionModule({ version, row, col }) && !isFormatModule({ version, row, col })) {
        free += 1;
      }
    }
  }
  return free;
}

describe('功能图案占位范围符合 QR 标准', () => {
  it.each([1, 2, 3, 4, 5, 6, 7])('版本 %s 的矩阵尺寸与参照实现一致', (version) => {
    const qr = new QRCode(version, QRErrorCorrectLevel.L);
    qr.addData('A'.repeat(Math.max(1, CAP_BYTES[version] - 2)));
    qr.make();
    expect(qr.getModuleCount()).toBe(version * 4 + 17);
  });

  it.each([1, 2, 3, 4, 5, 6, 7])('版本 %s 空闲模块足以容纳全部码字', (version) => {
    const free = countFreeModules(version);
    // info 空闲模块必须 ≥ 码字所需位，否则码字无法完整写入（内容会丢失）
    expect(free).toBeGreaterThanOrEqual(getTotalCodewords(version) * 8);
  });

  it('三个定位角 7×7 图案被占位', () => {
    const size = 21;
    for (const [br, bc] of [
      [0, 0],
      [0, size - 7],
      [size - 7, 0],
    ]) {
      // info 图案外环
      expect(isFunctionModule({ version: 1, row: br, col: bc })).toBe(true);
      expect(isFunctionModule({ version: 1, row: br + 6, col: bc + 6 })).toBe(true);
      // info 中心 3×3
      expect(isFunctionModule({ version: 1, row: br + 3, col: bc + 3 })).toBe(true);
    }
  });

  it('定位角之外的数据区不被误判为占位', () => {
    // info 左上定位角占位为行 0..7 × 列 0..7，第 9 行第 10 列应为数据区
    expect(isFunctionModule({ version: 1, row: 9, col: 10 })).toBe(false);
    expect(isFunctionModule({ version: 1, row: 12, col: 12 })).toBe(false);
    expect(isFormatModule({ version: 1, row: 12, col: 12 })).toBe(false);
  });

  it('定时图案第 6 行与第 6 列被占位', () => {
    for (let i = 8; i < 14; i += 1) {
      expect(isFunctionModule({ version: 1, row: 6, col: i })).toBe(true);
      expect(isFunctionModule({ version: 1, row: i, col: 6 })).toBe(true);
    }
  });

  it('校正图案 5×5 被占位（版本 2 中心 18,18）', () => {
    expect(isFunctionModule({ version: 2, row: 18, col: 18 })).toBe(true);
    expect(isFunctionModule({ version: 2, row: 16, col: 16 })).toBe(true);
    expect(isFunctionModule({ version: 2, row: 20, col: 20 })).toBe(true);
    // info 中心外 3 格属数据区
    expect(isFunctionModule({ version: 2, row: 15, col: 18 })).toBe(false);
  });

  it('版本 1 无校正图案', () => {
    // info 版本 1 不含校正图案，中心区域应为数据区
    expect(isFunctionModule({ version: 1, row: 18, col: 18 })).toBe(false);
  });

  it('格式信息区被占位且暗模块在内', () => {
    expect(isFormatModule({ version: 1, row: 8, col: 0 })).toBe(true);
    expect(isFormatModule({ version: 1, row: 0, col: 8 })).toBe(true);
    expect(isFormatModule({ version: 1, row: 8, col: 20 })).toBe(true);
    expect(isFormatModule({ version: 1, row: 20, col: 8 })).toBe(true);
    // info 暗模块位置 (size-8, 8) 属格式区
    expect(isFormatModule({ version: 1, row: 13, col: 8 })).toBe(true);
    // info 普通数据区不属于格式区
    expect(isFormatModule({ version: 1, row: 10, col: 10 })).toBe(false);
  });

  it('越界坐标一律视为占位', () => {
    expect(isFunctionModule({ version: 1, row: -1, col: 0 })).toBe(true);
    expect(isFunctionModule({ version: 1, row: 21, col: 0 })).toBe(true);
    expect(isFormatModule({ version: 1, row: -1, col: -1 })).toBe(true);
  });

  it('总码字数与独立编码器逐版本一致', () => {
    // info 交叉校验分块表：手填的表极易出错，用独立编码器逐版本比对可彻底防错
    for (let version = 1; version <= 40; version += 1) {
      const qr = new QRCode(version, QRErrorCorrectLevel.L);
      qr.addData('A');
      qr.make();
      const refTotal = (qr as unknown as { dataCache: number[] }).dataCache.length;
      expect({ version, mine: getTotalCodewords(version), ref: refTotal }).toEqual({
        version,
        mine: refTotal,
        ref: refTotal,
      });
    }
  });

  it('总码字数随版本单调不减', () => {
    let prev = 0;
    for (let version = 1; version <= 40; version += 1) {
      const total = getTotalCodewords(version);
      // info 标准总码字数逐版本递增或持平
      expect(total).toBeGreaterThanOrEqual(prev);
      // info 每个版本都必须配置了分块数据
      expect(total).toBeGreaterThan(0);
      prev = total;
    }
    // info 超出表范围返回 0
    expect(getTotalCodewords(41)).toBe(0);
    expect(getTotalCodewords(0)).toBe(0);
  });
});
