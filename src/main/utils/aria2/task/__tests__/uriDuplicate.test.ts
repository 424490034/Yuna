import {
  containsDownloadUri,
  isSameDownloadUri,
} from '../uriDuplicate';

describe('下载地址查重', () => {
  // 片段标识不影响资源身份
  it('忽略 HTTP 片段标识', () => {
    expect(
      isSameDownloadUri(
        'https://cdn.example.com/a.bin#section',
        'https://cdn.example.com/a.bin',
      ),
    ).toBe(true);
  });

  // 协议/主机/路径不同不应命中
  it('不同资源不命中', () => {
    expect(
      isSameDownloadUri(
        'https://cdn.example.com/a.bin',
        'https://cdn.example.com/b.bin',
      ),
    ).toBe(false);
    expect(
      isSameDownloadUri(
        'https://cdn.example.com/a.bin',
        'http://cdn.example.com/a.bin',
      ),
    ).toBe(false);
  });

  // 磁力链接按原文精确比较
  it('磁力链接按原样比较', () => {
    const magnet = 'magnet:?xt=urn:btih:abcdef&dn=demo';
    expect(isSameDownloadUri(magnet, magnet)).toBe(true);
    expect(isSameDownloadUri(magnet, `${magnet}&tr=x`)).toBe(false);
  });

  // 空值安全
  it('空地址不命中', () => {
    expect(isSameDownloadUri('', '')).toBe(false);
    expect(containsDownloadUri([''], 'https://a/b')).toBe(false);
  });

  // 列表命中
  it('列表命中目标地址', () => {
    expect(
      containsDownloadUri(
        ['https://x/a', 'https://cdn.example.com/a.bin#top'],
        'https://cdn.example.com/a.bin',
      ),
    ).toBe(true);
  });
});
