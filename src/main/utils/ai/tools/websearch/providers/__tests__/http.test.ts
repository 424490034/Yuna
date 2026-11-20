/**
 * 搜索源 HTTP 抓取字符集测试：GBK 头部声明与 Shift_JIS meta 嗅探不乱码
 * @jest-environment node
 */
import { getText } from '../http';

// GBK 编码的「中文」
const GBK_CHINESE = Uint8Array.from([0xd6, 0xd0, 0xce, 0xc4]);
// Shift_JIS 编码的「日本」
const SHIFT_JIS_JAPAN = Uint8Array.from([0x93, 0xfa, 0x96, 0x7b]);

// 构造带字符集头的响应（复制到独立 ArrayBuffer，满足 BodyInit 类型）
function htmlResponse(bytes: Uint8Array, contentType: string): Response {
  const body = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(body).set(bytes);
  return new Response(body, {
    status: 200,
    headers: { 'content-type': contentType },
  });
}

describe('getText 字符集解码', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('按 Content-Type 的 GBK 声明解码', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(htmlResponse(GBK_CHINESE, 'text/html; charset=gbk'));
    await expect(
      getText('https://example.com/gbk', { timeoutMs: 1_000 }),
    ).resolves.toBe('中文');
  });

  it('无头部声明时按 HTML meta 嗅探 Shift_JIS', async () => {
    const html = Buffer.concat([
      Buffer.from('<html><head><meta charset="shift_jis"></head><body>', 'latin1'),
      Buffer.from(SHIFT_JIS_JAPAN),
      Buffer.from('</body></html>', 'latin1'),
    ]);
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(htmlResponse(html, 'text/html'));
    const text = await getText('https://example.com/sjis', { timeoutMs: 1_000 });
    expect(text).toContain('日本');
  });
});
