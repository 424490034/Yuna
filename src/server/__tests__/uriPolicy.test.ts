/**
 * @jest-environment node
 */
import { dedupeUris, normalizeUri, normalizeUris } from '../core/uriPolicy';

/** 允许协议 */
const schemes = ['http', 'https', 'ftp', 'magnet'];

describe('uri policy', () => {
  it('接受 http/https/ftp/magnet', () => {
    expect(normalizeUri(' https://example.com/a.zip ', schemes)).toBe(
      'https://example.com/a.zip',
    );
    expect(normalizeUri('ftp://example.com/a.iso', schemes)).toBe(
      'ftp://example.com/a.iso',
    );
    const magnet = 'magnet:?xt=urn:btih:0123456789abcdef';
    expect(normalizeUri(magnet, schemes)).toBe(magnet);
  });

  it('拒绝不支持的协议', () => {
    expect(() => normalizeUri('file:///etc/passwd', schemes)).toThrow(
      '不支持的下载协议',
    );
  });

  it('拒绝畸形 magnet 与控制字符', () => {
    expect(() => normalizeUri('magnet:?dn=missing', schemes)).toThrow(
      'magnet 地址缺少 xt 参数',
    );
    expect(() =>
      normalizeUri('https://example.com/\u0000file', schemes),
    ).toThrow('控制字符');
  });

  it('按归一化地址去重并保留首次顺序', () => {
    expect(
      dedupeUris(['https://a.com/1', 'https://a.com/2', 'https://a.com/1']),
    ).toEqual(['https://a.com/1', 'https://a.com/2']);
  });

  it('批量校验数量与非字符串元素', () => {
    expect(
      normalizeUris(['https://a.com/1', 'https://a.com/2'], {
        allowedSchemes: schemes,
        maxTasks: 2,
      }),
    ).toHaveLength(2);
    expect(() =>
      normalizeUris(['https://a.com/1', 'https://a.com/2', 'https://a.com/3'], {
        allowedSchemes: schemes,
        maxTasks: 2,
      }),
    ).toThrow('单次最多添加 2 个任务');
    expect(() =>
      normalizeUris([1], { allowedSchemes: schemes, maxTasks: 2 }),
    ).toThrow('下载地址必须为字符串');
    expect(() =>
      normalizeUris([], { allowedSchemes: schemes, maxTasks: 2 }),
    ).toThrow('下载地址列表不能为空');
  });
});
