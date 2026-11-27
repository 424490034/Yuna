/**
 * imageWebpSupportCore 单测：WebP 编码能力探测与回退提示。
 *
 * 判据：
 * - buffer/file/stream 任一输出能力可用即视为支持；
 * - 输出能力缺失或探测为空时视为不可用；
 * - 回退提示区分「环境不支持」与「单次编码失败」。
 *
 * @jest-environment node
 */

import { isWebpEncodingSupported, webpFallbackNotice } from '../imageWebpSupportCore';

describe('WebP 编码能力探测', () => {
  it('任一输出能力可用即视为支持', () => {
    expect(isWebpEncodingSupported({ output: { buffer: true } })).toBe(true);
    expect(isWebpEncodingSupported({ output: { file: true } })).toBe(true);
    expect(isWebpEncodingSupported({ output: { stream: true } })).toBe(true);
  });

  it('输出能力缺失或探测为空时视为不可用', () => {
    expect(isWebpEncodingSupported(undefined)).toBe(false);
    expect(isWebpEncodingSupported({})).toBe(false);
    expect(isWebpEncodingSupported({ output: { buffer: false, file: false, stream: false } })).toBe(
      false,
    );
  });

  it('回退提示区分不支持与编码失败', () => {
    expect(webpFallbackNotice('unsupported', 'image/jpeg')).toContain('未启用 WebP');
    expect(webpFallbackNotice('unsupported', 'image/jpeg')).toContain('image/jpeg');
    expect(webpFallbackNotice('encode_failed', 'image/png')).toContain('编码失败');
    expect(webpFallbackNotice('encode_failed', 'image/png')).toContain('image/png');
  });
});
