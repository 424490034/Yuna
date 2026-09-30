/**
 * wechatBotQr.test — 二维码渲染核心测试
 * 覆盖：容量选版 / 数据码字 / 交错块 / PNG dataURL 产出 / 超容量降级
 */
import {
  renderQrPngDataUrl,
} from '../wechatBotQr';

describe('renderQrPngDataUrl', () => {
  it('短内容产出合法 PNG dataURL', () => {
    const url = renderQrPngDataUrl('https://example.com/abc');
    expect(url.startsWith('data:image/png;base64,')).toBe(true);
    // info base64 负载解码后应为 PNG 魔数
    const base64 = url.slice('data:image/png;base64,'.length);
    const buf = Buffer.from(base64, 'base64');
    expect(buf.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    );
    // info PNG 尾部 IEND chunk
    expect(buf.subarray(buf.length - 8, buf.length - 4).toString('ascii')).toBe('IEND');
  });

  it('同一输入产出稳定结果（确定性）', () => {
    const a = renderQrPngDataUrl('https://example.com/stable');
    const b = renderQrPngDataUrl('https://example.com/stable');
    expect(a).toBe(b);
  });

  it('不同输入产出不同结果', () => {
    const a = renderQrPngDataUrl('https://example.com/one');
    const b = renderQrPngDataUrl('https://example.com/two');
    expect(a).not.toBe(b);
  });

  it('长内容仍可渲染（多版本）', () => {
    const long = `https://ilinkai.weixin.qq.com/scan/${'x'.repeat(300)}`;
    const url = renderQrPngDataUrl(long);
    expect(url.startsWith('data:image/png;base64,')).toBe(true);
  });

  it('超容量内容返回空串（不抛错）', () => {
    const tooLong = 'a'.repeat(5000);
    expect(renderQrPngDataUrl(tooLong)).toBe('');
  });

  it('支持自定义 scale 与 margin', () => {
    const small = renderQrPngDataUrl('x', { scale: 2, marginModules: 1 });
    const large = renderQrPngDataUrl('x', { scale: 10, marginModules: 4 });
    expect(small.startsWith('data:image/png;base64,')).toBe(true);
    expect(large.length).toBeGreaterThan(small.length);
  });
});
