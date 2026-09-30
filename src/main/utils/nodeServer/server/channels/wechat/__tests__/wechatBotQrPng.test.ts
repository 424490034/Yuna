/**
 * wechatBotQrPng.test — PNG 编码结构与渲染参数测试
 *
 * 校验渲染产物的 PNG 结构合法性与尺寸推导正确性：
 * 扫码组件依赖浏览器直接解析该 dataURL，结构非法会导致界面空白。
 */
import { renderQrPngDataUrl } from '../wechatBotQr';

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** 解析 PNG 头与 chunk 列表 */
function parsePng(dataUrl: string): {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  chunks: string[];
} {
  const buf = Buffer.from(dataUrl.slice('data:image/png;base64,'.length), 'base64');
  const chunks: string[] = [];
  let offset = 8;
  while (offset < buf.length - 8) {
    const len = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    chunks.push(type);
    if (type === 'IEND') {
      break;
    }
    offset += 12 + len;
  }
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    bitDepth: buf[24],
    colorType: buf[25],
    chunks,
  };
}

describe('PNG 编码结构', () => {
  it('带 PNG 魔数与标准 chunk 序列', () => {
    const buf = Buffer.from(
      renderQrPngDataUrl('https://example.com/png-structure').slice('data:image/png;base64,'.length),
      'base64'
    );
    expect(buf.subarray(0, 8)).toEqual(PNG_MAGIC);
    const { chunks } = parsePng('data:image/png;base64,' + buf.toString('base64'));
    expect(chunks[0]).toBe('IHDR');
    expect(chunks[chunks.length - 1]).toBe('IEND');
    expect(chunks).toContain('IDAT');
  });

  it('IHDR 声明 8bit RGBA（色深 8，颜色类型 6）', () => {
    const info = parsePng(renderQrPngDataUrl('https://example.com/ihdr'));
    expect(info.bitDepth).toBe(8);
    expect(info.colorType).toBe(6);
  });

  it('宽高一致（正方形）', () => {
    const info = parsePng(renderQrPngDataUrl('https://example.com/square'));
    expect(info.width).toBe(info.height);
  });

  it('尺寸随 scale 线性放大', () => {
    const small = parsePng(renderQrPngDataUrl('x', { scale: 3, marginModules: 4 }));
    const large = parsePng(renderQrPngDataUrl('x', { scale: 12, marginModules: 4 }));
    expect(large.width).toBe(small.width * 4);
  });

  it('尺寸随 margin 增大', () => {
    const tight = parsePng(renderQrPngDataUrl('x', { scale: 6, marginModules: 2 }));
    const loose = parsePng(renderQrPngDataUrl('x', { scale: 6, marginModules: 6 }));
    expect(loose.width - tight.width).toBe((6 - 2) * 2 * 6);
  });

  it('超容量输入返回空串而非抛错', () => {
    expect(renderQrPngDataUrl('a'.repeat(8000))).toBe('');
  });

  it('空串输入不抛错（视为无可编码内容）', () => {
    // info 空内容长度为 0，仍属版本 1 可编码范围
    expect(() => renderQrPngDataUrl('')).not.toThrow();
  });
});
